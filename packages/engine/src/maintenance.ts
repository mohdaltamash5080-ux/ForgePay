import type { Engine, TenantScope } from './context.ts';
import { resolvePayment } from './payments.ts';
import { resolveRefund } from './refunds.ts';

const PAGE = 100;
/** Leaves brand-new work to the request that is still handling it. */
const GRACE_MS = 10_000;

export type SweepResult = {
  payments: number;
  refunds: number;
  orders: number;
  sessions: number;
  failures: { id: string; error: unknown }[];
};

type Unfinished = TenantScope & { id: string };

/** Visits every unfinished record in pages. One bad record does not stop the rest. */
async function visitAll(
  load: (afterId: string) => Promise<Unfinished[]>,
  visit: (scope: TenantScope, id: string) => Promise<{ status: string }>,
  failures: SweepResult['failures'],
): Promise<number> {
  let finished = 0;
  let afterId = '';
  for (;;) {
    const rows = await load(afterId);
    for (const { id, merchantId, mode } of rows) {
      try {
        const { status } = await visit({ merchantId, mode }, id);
        if (status !== 'PENDING') finished++;
      } catch (error) {
        failures.push({ id, error });
      }
    }
    if (rows.length < PAGE) return finished;
    afterId = rows.at(-1)!.id;
  }
}

/**
 * The safety net. Finishes anything left behind by a crash, a provider timeout
 * or a lost job. It is safe to run at any time, in several workers at once.
 */
export async function sweep(engine: Engine): Promise<SweepResult> {
  const { db } = engine;
  const now = engine.clock();
  const createdAt = { lte: new Date(now.getTime() - GRACE_MS) };
  const failures: SweepResult['failures'] = [];
  const page = (afterId: string) => ({
    where: { status: 'PENDING' as const, createdAt, id: { gt: afterId } },
    select: { id: true, merchantId: true, mode: true },
    orderBy: { id: 'asc' as const },
    take: PAGE,
  });

  const payments = await visitAll(
    (afterId) => db.payment.findMany(page(afterId)),
    (scope, id) => resolvePayment(engine, scope, id),
    failures,
  );
  const refunds = await visitAll(
    (afterId) => db.refund.findMany(page(afterId)),
    (scope, id) => resolveRefund(engine, scope, id),
    failures,
  );

  const sessions = await db.checkoutSession.updateMany({
    where: { status: 'OPEN', expiresAt: { lte: now } },
    data: { status: 'EXPIRED' },
  });
  // An order waits for its pending payment, which may still succeed. The update
  // locks each row and re-checks, so an order paid meanwhile is left alone.
  const orders = await db.$executeRaw`
    UPDATE orders SET status = 'EXPIRED', "updatedAt" = ${now}
    WHERE status = 'CREATED' AND "expiresAt" <= ${now} AND NOT EXISTS (
      SELECT 1 FROM payments
      WHERE payments."orderId" = orders.id AND payments.status IN ('PENDING', 'AUTHORISED')
    )`;
  return { payments, refunds, orders, sessions: sessions.count, failures };
}

const KEEP_WEBHOOKS_DAYS = 90;

/** Old webhook history, a batch at a time so that nothing else has to wait long. */
async function forgetOldWebhooks({ db }: Engine, now: Date): Promise<number> {
  const before = new Date(now.getTime() - KEEP_WEBHOOKS_DAYS * 86_400_000);
  let total = 0;
  for (;;) {
    const events = await db.webhookEvent.findMany({
      where: {
        createdAt: { lt: before },
        dispatchedAt: { not: null },
        deliveries: { none: { OR: [{ status: 'PENDING' }, { createdAt: { gte: before } }] } },
      },
      select: { id: true },
      take: 500,
    });
    if (events.length === 0) return total;
    const ids = events.map(({ id }) => id);
    await db.$transaction([
      db.webhookDelivery.deleteMany({ where: { eventId: { in: ids } } }),
      db.webhookEvent.deleteMany({ where: { id: { in: ids } } }),
    ]);
    total += ids.length;
  }
}

const VISITOR_HOURS = 24;

/**
 * Tidies the shared demo business: keys, webhooks and payment links that a
 * visitor made stop working after a day. What the demo store needs stays.
 */
async function tidySharedDemo({ db }: Engine, now: Date): Promise<number> {
  const createdAt = { lt: new Date(now.getTime() - VISITOR_HOURS * 3_600_000) };
  const merchant = { shared: true };
  const results = await db.$transaction([
    db.apiKey.updateMany({
      where: { merchant, createdAt, protected: false, revokedAt: null },
      data: { revokedAt: now },
    }),
    db.webhookEndpoint.updateMany({
      where: { merchant, createdAt, protected: false, disabledAt: null },
      data: { disabledAt: now },
    }),
    db.paymentLink.updateMany({
      where: { merchant, createdAt, status: 'ACTIVE' },
      data: { status: 'DISABLED' },
    }),
  ]);
  return results.reduce((sum, { count }) => sum + count, 0);
}

/** Deletes records that have served their purpose. */
export async function cleanUp(engine: Engine) {
  const { db } = engine;
  const now = engine.clock();
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const [idempotency, sessions, tokens] = await db.$transaction([
    db.idempotencyRecord.deleteMany({ where: { expiresAt: { lte: now } } }),
    db.session.deleteMany({ where: { expiresAt: { lte: weekAgo } } }),
    db.verificationToken.deleteMany({ where: { expiresAt: { lte: weekAgo } } }),
  ]);
  return {
    idempotency: idempotency.count,
    sessions: sessions.count,
    tokens: tokens.count,
    fromVisitors: await tidySharedDemo(engine, now),
    webhookEvents: await forgetOldWebhooks(engine, now),
  };
}
