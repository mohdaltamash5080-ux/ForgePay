import type { CreateRefundInput } from '@forgepay/contracts';
import { refundableAmount, refundLines, statusAfterRefund } from '@forgepay/core';
import type { Refund } from '@forgepay/db';
import type { RefundResult } from '@forgepay/providers';
import {
  EngineError,
  inTransaction,
  lockPayment,
  notFound,
  providerFor,
  recordEvent,
  type Engine,
  type TenantScope,
} from './context.ts';
import { postToLedger } from './ledger.ts';
import { changeStatus, findPayment } from './payments.ts';
import { presentRefund } from './present.ts';

/**
 * Refunds all or part of a payment. The amount is reserved under a lock before
 * the provider is called, so refunds running at the same time cannot add up to
 * more than was paid. Calling again with the same ID continues the first one.
 */
export async function createRefund(
  engine: Engine,
  scope: TenantScope,
  id: string,
  input: CreateRefundInput,
): Promise<Refund> {
  const now = engine.clock();
  const refund = await inTransaction(engine, scope, async (tx) => {
    const payment = await lockPayment(tx, scope, input.paymentId);
    if (!payment) throw notFound('Payment');
    const existing = await tx.refund.findUnique({ where: { id } });
    if (existing) return existing;

    if (payment.capturedAmount === 0n) {
      throw new EngineError('PAYMENT_NOT_REFUNDABLE', 'Only a captured payment can be refunded.');
    }
    const available = refundableAmount(payment);
    const amount = input.amount === undefined ? available : BigInt(input.amount);
    if (available === 0n) {
      throw new EngineError('PAYMENT_NOT_REFUNDABLE', 'Nothing is left to refund.');
    }
    if (amount > available) {
      throw new EngineError(
        'REFUND_EXCEEDS_BALANCE',
        `At most ${available} (in the smallest currency unit) can still be refunded.`,
      );
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: { refundPendingAmount: { increment: amount }, updatedAt: now },
    });
    const created = await tx.refund.create({
      data: {
        id,
        ...scope,
        paymentId: payment.id,
        amount,
        currency: payment.currency,
        reason: input.reason ?? null,
        createdAt: now,
      },
    });
    await recordEvent(tx, scope, now, 'refund.created', presentRefund(created));
    return created;
  });
  return resolveRefund(engine, scope, refund.id);
}

/** Sends a pending refund to the provider and saves the answer. Safe to repeat. */
export async function resolveRefund(
  engine: Engine,
  scope: TenantScope,
  id: string,
): Promise<Refund> {
  const refund = await getRefund(engine, scope, id);
  if (refund.status !== 'PENDING') return refund;
  const { paymentId, amount } = refund;
  const payment = await findPayment(engine, scope, paymentId);
  const result = await providerFor(engine, payment).refund({ refundId: id, paymentId, amount });
  return applyRefundResult(engine, scope, refund, result);
}

async function applyRefundResult(
  engine: Engine,
  scope: TenantScope,
  { id, paymentId }: Refund,
  result: RefundResult,
): Promise<Refund> {
  const now = engine.clock();
  return inTransaction(engine, scope, async (tx) => {
    const payment = (await lockPayment(tx, scope, paymentId))!;
    const refund = await tx.refund.findUniqueOrThrow({ where: { id } });
    if (refund.status !== 'PENDING') return refund;

    const succeeded = result.status === 'succeeded';
    const updated = await tx.refund.update({
      where: { id },
      data: {
        status: succeeded ? 'SUCCEEDED' : 'FAILED',
        providerReference: result.reference,
        failureCode: result.failureCode ?? null,
      },
    });
    const refundPendingAmount = payment.refundPendingAmount - refund.amount;
    if (succeeded) {
      const refundedAmount = payment.refundedAmount + refund.amount;
      const after = await changeStatus(
        tx,
        scope,
        now,
        payment,
        statusAfterRefund(payment.capturedAmount, refundedAmount),
        `Refund ${id}`,
        { refundPendingAmount, refundedAmount },
      );
      await postToLedger(tx, scope, {
        kind: 'REFUND',
        payment: after,
        refund: updated,
        lines: refundLines(refund.amount),
        now,
      });
    } else {
      await tx.payment.update({
        where: { id: paymentId },
        data: { refundPendingAmount, updatedAt: now },
      });
    }
    const event = succeeded ? 'refund.succeeded' : 'refund.failed';
    await recordEvent(tx, scope, now, event, presentRefund(updated));
    return updated;
  });
}

export async function getRefund(engine: Engine, scope: TenantScope, id: string): Promise<Refund> {
  const refund = await inTransaction(engine, scope, (tx) =>
    tx.refund.findUnique({ where: { id } }),
  );
  if (!refund) throw notFound('Refund');
  return refund;
}
