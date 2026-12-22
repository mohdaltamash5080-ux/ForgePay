import type { ListPaymentsQuery } from '@forgepay/contracts';
import { assertTransition, captureLines, type PaymentStatus } from '@forgepay/core';
import { newId, type Payment, type PaymentStatusChange, type Refund } from '@forgepay/db';
import { ProviderTimeoutError, type ChargeResult } from '@forgepay/providers';
import {
  EngineError,
  inTransaction,
  lockOrder,
  lockPayment,
  notFound,
  providerFor,
  recordEvent,
  type Engine,
  type TenantScope,
  type Tx,
} from './context.ts';
import { postToLedger } from './ledger.ts';
import { assertLinkAccepts } from './links.ts';
import { assertPayable } from './orders.ts';
import { cursorFilter, toPage } from './paging.ts';
import { failureMessage, presentPayment } from './present.ts';

export const PAYMENT_LIFETIME_MS = 15 * 60_000;

/** The only way a payment's status changes: checked, saved and added to its history. */
export async function changeStatus(
  tx: Tx,
  scope: TenantScope,
  now: Date,
  payment: Payment,
  to: PaymentStatus,
  cause: string,
  changes: Partial<Payment> = {},
): Promise<Payment> {
  assertTransition(payment.status, to);
  const updated = await tx.payment.update({
    where: { id: payment.id },
    data: { ...changes, status: to, updatedAt: now },
  });
  await tx.paymentStatusChange.create({
    data: {
      id: newId('paymentStatusChange'),
      ...scope,
      paymentId: payment.id,
      fromStatus: payment.status,
      toStatus: to,
      cause,
      createdAt: now,
    },
  });
  return updated;
}

/**
 * Starts a payment for an order. The amount always comes from the stored order.
 *
 * Three steps, on purpose:
 *   1. save the payment as pending (short transaction)
 *   2. call the provider (no transaction, so a slow provider blocks nobody)
 *   3. save the provider's answer (short transaction)
 * If the server stops between steps, the worker finds the pending payment and
 * finishes step 3 by asking the provider what happened.
 */
export async function payOrder(
  engine: Engine,
  scope: TenantScope,
  orderId: string,
  instrumentId: string,
): Promise<Payment> {
  const provider = engine.providers.SANDBOX;
  const instrument = provider.instruments.find((i) => i.id === instrumentId);
  if (!instrument) {
    throw new EngineError('VALIDATION_FAILED', 'That is not a sandbox way to pay.');
  }
  const now = engine.clock();

  const payment = await inTransaction(engine, scope, async (tx) => {
    const order = await lockOrder(tx, scope, orderId);
    if (!order) throw notFound('Order');
    assertPayable(order, now);
    const active = await tx.payment.findFirst({
      where: { orderId, status: { in: ['PENDING', 'AUTHORISED'] } },
    });
    if (active) {
      throw new EngineError('PAYMENT_IN_PROGRESS', 'A payment for this order is in progress.');
    }
    if (order.paymentLinkId) await assertLinkAccepts(tx, scope, order.paymentLinkId, now);

    const created = await tx.payment.create({
      data: {
        id: newId('payment'),
        ...scope,
        orderId,
        provider: provider.id,
        method: instrument.method,
        instrument: instrument.id,
        amount: order.amount,
        currency: order.currency,
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + PAYMENT_LIFETIME_MS),
      },
    });
    await tx.paymentStatusChange.create({
      data: {
        id: newId('paymentStatusChange'),
        ...scope,
        paymentId: created.id,
        toStatus: 'PENDING',
        cause: 'Customer submitted checkout',
        createdAt: now,
      },
    });
    await tx.paymentAttempt.create({
      data: {
        id: newId('paymentAttempt'),
        ...scope,
        paymentId: created.id,
        attemptNumber: 1,
        startedAt: now,
      },
    });
    await recordEvent(tx, scope, now, 'payment.created', presentPayment(created));
    return created;
  });

  let result: ChargeResult;
  try {
    result = await provider.charge({
      paymentId: payment.id,
      instrument: instrument.id,
      amount: payment.amount,
      currency: payment.currency,
    });
  } catch (error) {
    if (!(error instanceof ProviderTimeoutError)) throw error;
    // Unknown is not failed: the money may have moved. Stay pending and ask later.
    await inTransaction(engine, scope, (tx) =>
      tx.paymentAttempt.updateMany({
        where: { paymentId: payment.id, outcome: 'STARTED' },
        data: { outcome: 'TIMED_OUT', finishedAt: engine.clock() },
      }),
    );
    return payment;
  }
  return applyChargeResult(engine, scope, payment.id, result);
}

/**
 * Saves what the provider said. Safe to call many times, and from several places
 * at once: only the first call that finds the payment pending changes anything.
 */
export async function applyChargeResult(
  engine: Engine,
  scope: TenantScope,
  paymentId: string,
  result: ChargeResult,
  cancelledAs: 'CANCELLED' | 'EXPIRED' = 'CANCELLED',
): Promise<Payment> {
  const now = engine.clock();
  return inTransaction(engine, scope, async (tx) => {
    const found = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!found) throw notFound('Payment');
    await lockOrder(tx, scope, found.orderId);
    const payment = (await lockPayment(tx, scope, paymentId))!;
    if (payment.status !== 'PENDING' || result.status === 'pending') return payment;
    if (result.amount !== payment.amount || result.currency !== payment.currency) {
      throw new Error(`The provider's amount does not match payment ${paymentId}`);
    }

    await tx.paymentAttempt.updateMany({
      where: { paymentId, outcome: { in: ['STARTED', 'TIMED_OUT'] } },
      data: {
        outcome: result.status === 'succeeded' ? 'SUCCEEDED' : 'FAILED',
        providerReference: result.reference,
        errorCode: result.failureCode ?? (result.status === 'cancelled' ? 'cancelled' : null),
        finishedAt: now,
      },
    });
    const providerReference = result.reference;

    if (result.status === 'failed') {
      const failureCode = result.failureCode ?? 'unknown';
      const failed = await changeStatus(tx, scope, now, payment, 'FAILED', 'Provider declined', {
        providerReference,
        failureCode,
        failureMessage: failureMessage(failureCode),
      });
      await recordEvent(tx, scope, now, 'payment.failed', presentPayment(failed));
      return failed;
    }

    if (result.status === 'cancelled') {
      const expired = cancelledAs === 'EXPIRED';
      const closed = await changeStatus(
        tx,
        scope,
        now,
        payment,
        cancelledAs,
        expired ? 'Not completed in time' : 'Cancelled by the customer',
        { providerReference },
      );
      const event = expired ? 'payment.expired' : 'payment.cancelled';
      await recordEvent(tx, scope, now, event, presentPayment(closed));
      return closed;
    }

    const authorised = await changeStatus(
      tx,
      scope,
      now,
      payment,
      'AUTHORISED',
      'Provider approved',
      { providerReference },
    );
    await recordEvent(tx, scope, now, 'payment.authorised', presentPayment(authorised));
    const captured = await changeStatus(
      tx,
      scope,
      now,
      authorised,
      'CAPTURED',
      'Captured automatically',
      { capturedAmount: payment.amount },
    );
    await postToLedger(tx, scope, {
      kind: 'CAPTURE',
      payment: captured,
      lines: captureLines(captured.amount),
      now,
    });
    await tx.order.update({ where: { id: payment.orderId }, data: { status: 'PAID' } });
    await tx.checkoutSession.updateMany({
      where: { orderId: payment.orderId, status: 'OPEN' },
      data: { status: 'COMPLETED' },
    });
    await recordEvent(tx, scope, now, 'payment.succeeded', presentPayment(captured));
    return captured;
  });
}

/**
 * Finishes a pending payment: asks the provider what happened and, once time is
 * up, has the provider cancel it. The provider cancels first, so a payment can
 * never be marked expired here while it succeeds there.
 */
export async function resolvePayment(
  engine: Engine,
  scope: TenantScope,
  paymentId: string,
): Promise<Payment> {
  const payment = await findPayment(engine, scope, paymentId);
  if (payment.status !== 'PENDING') return payment;
  const provider = providerFor(engine, payment);
  if (payment.expiresAt <= engine.clock()) {
    return applyChargeResult(
      engine,
      scope,
      paymentId,
      await provider.cancel({ paymentId, amount: payment.amount, currency: payment.currency }),
      'EXPIRED',
    );
  }
  const result = await provider.lookup(paymentId);
  return result ? applyChargeResult(engine, scope, paymentId, result) : payment;
}

/** Cancels a pending payment. If it had already succeeded, it stays successful. */
export async function cancelPayment(
  engine: Engine,
  scope: TenantScope,
  paymentId: string,
): Promise<Payment> {
  const payment = await findPayment(engine, scope, paymentId);
  if (payment.status !== 'PENDING') return payment;
  const { amount, currency } = payment;
  const result = await providerFor(engine, payment).cancel({ paymentId, amount, currency });
  return applyChargeResult(engine, scope, paymentId, result);
}

export async function findPayment(engine: Engine, scope: TenantScope, id: string) {
  const payment = await inTransaction(engine, scope, (tx) =>
    tx.payment.findUnique({ where: { id } }),
  );
  if (!payment) throw notFound('Payment');
  return payment;
}

export type PaymentWithDetails = Payment & {
  statusChanges: PaymentStatusChange[];
  refunds: Refund[];
};

export async function getPayment(
  engine: Engine,
  scope: TenantScope,
  id: string,
): Promise<PaymentWithDetails> {
  const payment = await inTransaction(engine, scope, (tx) =>
    tx.payment.findUnique({
      where: { id },
      include: {
        statusChanges: { orderBy: { sequence: 'asc' } },
        refunds: { orderBy: { createdAt: 'asc' } },
      },
    }),
  );
  if (!payment) throw notFound('Payment');
  return payment;
}

/** Newest first. The cursor marks a position, so new payments never shift pages. */
export async function listPayments(engine: Engine, scope: TenantScope, query: ListPaymentsQuery) {
  const { limit, cursor, status, orderId } = query;
  const rows = await inTransaction(engine, scope, (tx) =>
    tx.payment.findMany({
      where: { ...(status && { status }), ...(orderId && { orderId }), ...cursorFilter(cursor) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    }),
  );
  return toPage(rows, limit);
}
