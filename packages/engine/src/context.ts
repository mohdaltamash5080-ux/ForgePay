import type { ErrorCode, WebhookEventType } from '@forgepay/contracts';
import {
  forTenant,
  newId,
  type Database,
  type Prisma,
  type TenantDatabase,
  type TenantScope,
} from '@forgepay/db';
import type { PaymentProvider, Providers } from '@forgepay/providers';

/** What the engine needs. The clock can be replaced, so tests need not wait. */
export type Engine = {
  db: Database;
  providers: Providers;
  clock: () => Date;
  /** Called after new events are saved, so they can be delivered without delay. */
  onEvents?: () => void;
};

export type { TenantScope };

export type Tx = Parameters<Parameters<TenantDatabase['$transaction']>[0]>[0];

/** A rule was broken in a way the caller should hear about. */
export class EngineError extends Error {
  override name = 'EngineError';
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** A database client limited to one merchant's data in one mode. */
export function forScope(engine: Engine, scope: TenantScope): TenantDatabase {
  if (scope.mode !== 'TEST') {
    throw new EngineError('LIVE_MODE_DISABLED', 'Live mode is not available.');
  }
  return forTenant(engine.db, scope);
}

export const notFound = (what: string) => new EngineError('NOT_FOUND', `${what} not found.`);

/** Runs database work as one unit, limited to one merchant's data in one mode. */
export async function inTransaction<T>(
  engine: Engine,
  scope: TenantScope,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  let hasEvents = false;
  // Requests for the same payment queue up behind its lock, hence the patience.
  const result = await forScope(engine, scope).$transaction(
    async (tx) => {
      const value = await work(tx);
      hasEvents = withEvents.has(tx);
      return value;
    },
    { maxWait: 15_000, timeout: 15_000 },
  );
  if (hasEvents) engine.onEvents?.();
  return result;
}

/** Transactions that have saved at least one event. */
const withEvents = new WeakSet<Tx>();

export const providerFor = (engine: Engine, payment: { provider: PaymentProvider['id'] }) =>
  engine.providers[payment.provider];

// Locks. "FOR UPDATE" makes other transactions wait until this one finishes.
// Always lock the order before its payment: a fixed sequence prevents deadlock.

export async function lockOrder(tx: Tx, scope: TenantScope, id: string) {
  await tx.$queryRaw`
    SELECT 1 FROM orders WHERE id = ${id} AND "merchantId" = ${scope.merchantId} FOR UPDATE`;
  return tx.order.findUnique({ where: { id } });
}

export async function lockPayment(tx: Tx, scope: TenantScope, id: string) {
  await tx.$queryRaw`
    SELECT 1 FROM payments WHERE id = ${id} AND "merchantId" = ${scope.merchantId} FOR UPDATE`;
  return tx.payment.findUnique({ where: { id } });
}

/** Saves an event with the change it describes. packages/webhooks delivers it. */
export async function recordEvent(
  tx: Tx,
  scope: TenantScope,
  now: Date,
  type: WebhookEventType,
  payload: object,
) {
  await tx.webhookEvent.create({
    data: {
      id: newId('webhookEvent'),
      ...scope,
      type,
      payload: payload as Prisma.InputJsonObject,
      createdAt: now,
    },
  });
  withEvents.add(tx);
}
