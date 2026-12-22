import type { CreateCheckoutSessionInput, CreateOrderInput } from '@forgepay/contracts';
import { newId, type CheckoutSession, type Order } from '@forgepay/db';
import {
  EngineError,
  inTransaction,
  lockOrder,
  notFound,
  type Engine,
  type TenantScope,
  type Tx,
} from './context.ts';

export const ORDER_LIFETIME_MS = 24 * 3_600_000;
export const CHECKOUT_LIFETIME_MS = 30 * 60_000;

async function saveCustomer(
  tx: Tx,
  scope: TenantScope,
  now: Date,
  customer: NonNullable<CreateOrderInput['customer']>,
  mayUpdate: boolean,
): Promise<string> {
  await tx.customer.createMany({
    data: { id: newId('customer'), ...scope, ...customer, createdAt: now },
    skipDuplicates: true,
  });
  const key = { merchantId_mode_email: { ...scope, email: customer.email } };
  const { id } = await tx.customer.findUniqueOrThrow({ where: key });
  const { name, phone } = customer;
  if (mayUpdate && (name || phone)) {
    await tx.customer.update({
      where: { id },
      data: { ...(name && { name }), ...(phone && { phone }) },
    });
  }
  return id;
}

/** Creates an order. Calling again with the same ID returns the first one. */
export async function createOrder(
  engine: Engine,
  scope: TenantScope,
  id: string,
  input: CreateOrderInput,
  /** Set when a visitor starts the order from a payment link. */
  paymentLinkId: string | null = null,
): Promise<Order> {
  const now = engine.clock();
  return inTransaction(engine, scope, async (tx) => {
    const existing = await tx.order.findUnique({ where: { id } });
    if (existing) return existing;
    const { customer, receipt, description, amount, currency, metadata } = input;
    // Anyone can type any email into a payment link, so that never changes the
    // details the merchant already has for a customer.
    const mayUpdate = paymentLinkId === null;
    const customerId = customer ? await saveCustomer(tx, scope, now, customer, mayUpdate) : null;
    return tx.order.create({
      data: {
        id,
        ...scope,
        customerId,
        paymentLinkId,
        amount: BigInt(amount),
        currency,
        receipt: receipt ?? null,
        description: description ?? null,
        metadata,
        createdAt: now,
        expiresAt: new Date(now.getTime() + ORDER_LIFETIME_MS),
      },
    });
  });
}

export async function getOrder(engine: Engine, scope: TenantScope, id: string): Promise<Order> {
  const order = await inTransaction(engine, scope, (tx) => tx.order.findUnique({ where: { id } }));
  if (!order) throw notFound('Order');
  return order;
}

export function assertPayable(order: Order, now: Date) {
  if (order.status === 'PAID') {
    throw new EngineError('ORDER_NOT_PAYABLE', 'This order is already paid.');
  }
  if (order.status !== 'CREATED' || order.expiresAt <= now) {
    throw new EngineError('ORDER_NOT_PAYABLE', 'This order can no longer be paid.');
  }
}

/** Customers are only ever sent back to sites the merchant has registered. */
function assertAllowedUrl(url: string | undefined, allowedOrigins: string[]) {
  if (url && !allowedOrigins.includes(new URL(url).origin)) {
    throw new EngineError(
      'RETURN_URL_NOT_ALLOWED',
      `${new URL(url).origin} is not on this merchant's list of return addresses.`,
    );
  }
}

export async function createCheckoutSession(
  engine: Engine,
  scope: TenantScope,
  id: string,
  tokenHash: string,
  input: CreateCheckoutSessionInput,
): Promise<CheckoutSession> {
  const now = engine.clock();
  const merchant = await engine.db.merchant.findUniqueOrThrow({ where: { id: scope.merchantId } });
  assertAllowedUrl(input.successUrl, merchant.returnOrigins);
  assertAllowedUrl(input.cancelUrl, merchant.returnOrigins);

  return inTransaction(engine, scope, async (tx) => {
    const existing = await tx.checkoutSession.findUnique({ where: { id } });
    if (existing) return existing;
    const order = await lockOrder(tx, scope, input.orderId);
    if (!order) throw notFound('Order');
    assertPayable(order, now);
    const expiresAt = Math.min(now.getTime() + CHECKOUT_LIFETIME_MS, order.expiresAt.getTime());
    return tx.checkoutSession.create({
      data: {
        id,
        ...scope,
        orderId: order.id,
        tokenHash,
        successUrl: input.successUrl ?? null,
        cancelUrl: input.cancelUrl ?? null,
        createdAt: now,
        expiresAt: new Date(expiresAt),
      },
    });
  });
}
