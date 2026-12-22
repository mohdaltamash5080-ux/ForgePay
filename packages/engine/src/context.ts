import type { ErrorCode } from '@forgepay/contracts';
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
export type Engine = { db: Database; providers: Providers; clock: () => Date };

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
  // Requests for the same payment queue up behind its lock, hence the patience.
  return forScope(engine, scope).$transaction(work, { maxWait: 15_000, timeout: 15_000 });
}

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

export type EventType =
  | 'payment.created'
  | 'payment.authorised'
  | 'payment.succeeded'
  | 'payment.failed'
  | 'payment.expired'
  | 'payment.cancelled'
  | 'refund.created'
  | 'refund.succeeded'
  | 'refund.failed';

/** Saves an event with the change it describes. Phase 5 delivers these as webhooks. */
export async function recordEvent(
  tx: Tx,
  scope: TenantScope,
  now: Date,
  type: EventType,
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
}
