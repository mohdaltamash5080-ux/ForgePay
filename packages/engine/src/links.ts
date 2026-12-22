import type {
  CreatePaymentLinkInput,
  ListQuery,
  PaymentLinkBody,
  PublicPaymentLink,
  StartPaymentLinkInput,
} from '@forgepay/contracts';
import { newId, newLinkSlug, type PaymentLink } from '@forgepay/db';
import {
  EngineError,
  inTransaction,
  notFound,
  type Engine,
  type TenantScope,
  type Tx,
} from './context.ts';
import { createOrder } from './orders.ts';
import { cursorFilter, toPage } from './paging.ts';

/** A link as the API shows it, before its web address is added. */
export type PaymentLinkView = Omit<PaymentLinkBody, 'url'> & { slug: string };

function statusOf(link: PaymentLink, paid: number, now: Date): PaymentLinkBody['status'] {
  if (link.status === 'DISABLED') return 'DISABLED';
  if (link.maxPayments !== null && paid >= link.maxPayments) return 'COMPLETED';
  if (link.expiresAt && link.expiresAt <= now) return 'EXPIRED';
  return 'ACTIVE';
}

const present = (link: PaymentLink, paid: number, now: Date): PaymentLinkView => ({
  id: link.id,
  object: 'payment_link',
  mode: link.mode,
  slug: link.slug,
  title: link.title,
  description: link.description,
  amount: Number(link.amount),
  currency: link.currency,
  status: statusOf(link, paid, now),
  maxPayments: link.maxPayments,
  paymentsCount: paid,
  expiresAt: link.expiresAt?.toISOString() ?? null,
  createdAt: link.createdAt.toISOString(),
});

const countPaid = (tx: Tx, paymentLinkId: string) =>
  tx.order.count({ where: { paymentLinkId, status: 'PAID' } });

/** Creates a link. Calling again with the same ID returns the first one. */
export async function createPaymentLink(
  engine: Engine,
  scope: TenantScope,
  id: string,
  input: CreatePaymentLinkInput,
): Promise<PaymentLinkView> {
  const now = engine.clock();
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
  if (expiresAt && expiresAt <= now) {
    throw new EngineError('VALIDATION_FAILED', 'The end date must be in the future.');
  }
  return inTransaction(engine, scope, async (tx) => {
    const existing = await tx.paymentLink.findUnique({ where: { id } });
    if (existing) return present(existing, await countPaid(tx, id), now);
    const link = await tx.paymentLink.create({
      data: {
        id,
        ...scope,
        slug: newLinkSlug(),
        title: input.title,
        description: input.description ?? null,
        amount: BigInt(input.amount),
        currency: input.currency,
        maxPayments: input.maxPayments ?? null,
        expiresAt,
        createdAt: now,
      },
    });
    return present(link, 0, now);
  });
}

export async function getPaymentLink(engine: Engine, scope: TenantScope, id: string) {
  return inTransaction(engine, scope, async (tx) => {
    const link = await tx.paymentLink.findUnique({ where: { id } });
    if (!link) throw notFound('Payment link');
    return present(link, await countPaid(tx, id), engine.clock());
  });
}

export async function listPaymentLinks(
  engine: Engine,
  scope: TenantScope,
  { limit, cursor }: ListQuery,
) {
  return inTransaction(engine, scope, async (tx) => {
    const rows = await tx.paymentLink.findMany({
      where: cursorFilter(cursor),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const { items, nextCursor } = toPage(rows, limit);
    const counts = await tx.order.groupBy({
      by: ['paymentLinkId'],
      where: { paymentLinkId: { in: items.map(({ id }) => id) }, status: 'PAID' },
      _count: true,
    });
    const paid = new Map(counts.map((row) => [row.paymentLinkId, row._count]));
    const now = engine.clock();
    return { items: items.map((link) => present(link, paid.get(link.id) ?? 0, now)), nextCursor };
  });
}

export async function setPaymentLinkEnabled(
  engine: Engine,
  scope: TenantScope,
  id: string,
  enabled: boolean,
) {
  await inTransaction(engine, scope, (tx) =>
    tx.paymentLink.updateMany({
      where: { id },
      data: { status: enabled ? 'ACTIVE' : 'DISABLED' },
    }),
  );
  return getPaymentLink(engine, scope, id);
}

const closed = (message: string) => new EngineError('PAYMENT_LINK_CLOSED', message);

/**
 * Called just before a payment starts. Locking the link makes customers who pay
 * at the same moment take turns, so its limit can never be passed. Payments that
 * are still pending count too, because they may succeed.
 */
export async function assertLinkAccepts(tx: Tx, scope: TenantScope, id: string, now: Date) {
  await tx.$queryRaw`
    SELECT 1 FROM payment_links WHERE id = ${id} AND "merchantId" = ${scope.merchantId} FOR UPDATE`;
  const link = await tx.paymentLink.findUniqueOrThrow({ where: { id } });
  const taken = await tx.order.count({
    where: {
      paymentLinkId: id,
      OR: [
        { status: 'PAID' },
        { payments: { some: { status: { in: ['PENDING', 'AUTHORISED'] } } } },
      ],
    },
  });
  const status = statusOf(link, taken, now);
  if (status === 'COMPLETED') throw closed('This payment link has reached its limit.');
  if (status !== 'ACTIVE') throw closed('This payment link is no longer open.');
}

async function findBySlug(engine: Engine, slug: string) {
  const link = await engine.db.paymentLink.findUnique({
    where: { slug },
    include: { merchant: true },
  });
  if (!link) throw notFound('Payment link');
  const scope: TenantScope = { merchantId: link.merchantId, mode: link.mode };
  const paid = await inTransaction(engine, scope, (tx) => countPaid(tx, link.id));
  return { link, scope, status: statusOf(link, paid, engine.clock()) };
}

export async function getPublicPaymentLink(
  engine: Engine,
  slug: string,
): Promise<PublicPaymentLink> {
  const { link, status } = await findBySlug(engine, slug);
  const { merchant, title, description, amount, currency } = link;
  return {
    merchantName: merchant.name,
    brandColor: merchant.brandColor,
    title,
    description,
    amount: Number(amount),
    currency,
    status: merchant.status === 'ACTIVE' ? status : 'DISABLED',
  };
}

/** Creates an order for someone who opened the link. The link sets the amount. */
export async function startPaymentLink(
  engine: Engine,
  slug: string,
  customer: StartPaymentLinkInput,
) {
  const { link, scope, status } = await findBySlug(engine, slug);
  if (link.merchant.status !== 'ACTIVE' || status !== 'ACTIVE') {
    throw closed('This payment link is no longer open.');
  }
  const order = await createOrder(
    engine,
    scope,
    newId('order'),
    {
      amount: Number(link.amount),
      currency: link.currency as CreatePaymentLinkInput['currency'],
      description: link.title,
      customer,
      metadata: {},
    },
    link.id,
  );
  return { order, scope };
}
