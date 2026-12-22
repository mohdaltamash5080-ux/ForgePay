import type {
  AdminDisputeRow,
  DisputeBody,
  DisputeReason,
  DisputesQuery,
  Page,
} from '@forgepay/contracts';
import { refundableAmount, refundLines } from '@forgepay/core';
import { newId, type Dispute } from '@forgepay/db';
import {
  EngineError,
  inTransaction,
  lockPayment,
  notFound,
  type Engine,
  type TenantScope,
} from './context.ts';
import { postToLedger } from './ledger.ts';
import { cursorFilter, toPage } from './paging.ts';

export const presentDispute = (dispute: Dispute): DisputeBody => ({
  id: dispute.id,
  paymentId: dispute.paymentId,
  amount: Number(dispute.amount),
  currency: dispute.currency,
  reason: dispute.reason as DisputeReason,
  status: dispute.status,
  createdAt: dispute.createdAt.toISOString(),
  resolvedAt: dispute.resolvedAt?.toISOString() ?? null,
});

type Input = { reason: DisputeReason; amount?: number | undefined };

/**
 * A customer asks their bank for the money back. Until it is decided, the
 * amount is held: it cannot be refunded as well, or the customer could be paid
 * twice.
 */
export async function openDispute(
  engine: Engine,
  scope: TenantScope,
  paymentId: string,
  { reason, amount: wanted }: Input,
): Promise<Dispute> {
  const now = engine.clock();
  return inTransaction(engine, scope, async (tx) => {
    const payment = await lockPayment(tx, scope, paymentId);
    if (!payment) throw notFound('Payment');
    if (await tx.dispute.findFirst({ where: { paymentId } })) {
      throw new EngineError('NOT_DISPUTABLE', 'This payment has already been disputed.');
    }
    const available = refundableAmount(payment);
    if (available <= 0n) {
      throw new EngineError('NOT_DISPUTABLE', 'There is no money left on this payment to dispute.');
    }
    const amount = wanted === undefined ? available : BigInt(wanted);
    if (amount > available) {
      throw new EngineError(
        'NOT_DISPUTABLE',
        `At most ${available} (in the smallest currency unit) can be disputed.`,
      );
    }
    await tx.payment.update({
      where: { id: paymentId },
      data: { disputedAmount: amount, updatedAt: now },
    });
    return tx.dispute.create({
      data: {
        id: newId('dispute'),
        ...scope,
        paymentId,
        amount,
        currency: payment.currency,
        reason,
        createdAt: now,
      },
    });
  });
}

/** Won: the merchant keeps the money. Lost: it leaves the merchant's balance. */
export async function resolveDispute(
  engine: Engine,
  id: string,
  outcome: 'WON' | 'LOST',
): Promise<Dispute> {
  const found = await engine.db.dispute.findUnique({ where: { id } });
  if (!found) throw notFound('Dispute');
  const scope: TenantScope = { merchantId: found.merchantId, mode: found.mode };
  const now = engine.clock();
  return inTransaction(engine, scope, async (tx) => {
    const payment = (await lockPayment(tx, scope, found.paymentId))!;
    const dispute = await tx.dispute.findUniqueOrThrow({ where: { id } });
    if (dispute.status !== 'OPEN') {
      throw new EngineError('ALREADY_DECIDED', 'This dispute has already been decided.');
    }
    const updated = await tx.dispute.update({
      where: { id },
      data: { status: outcome, resolvedAt: now },
    });
    if (outcome === 'WON') {
      await tx.payment.update({
        where: { id: payment.id },
        data: { disputedAmount: 0n, updatedAt: now },
      });
    } else {
      // Money moves the same way as in a refund, but it is not one: the
      // merchant did not agree to it. So it has a kind of its own.
      const lines = refundLines(dispute.amount);
      await postToLedger(tx, scope, { kind: 'REVERSAL', payment, lines, now });
      await tx.payment.update({ where: { id: payment.id }, data: { updatedAt: now } });
    }
    return updated;
  });
}

/** For administrators: disputes of every merchant. */
export async function listAllDisputes(
  { db }: Engine,
  { status, limit, cursor }: DisputesQuery,
): Promise<Page<AdminDisputeRow>> {
  const rows = await db.dispute.findMany({
    where: { ...(status && { status }), ...cursorFilter(cursor) },
    include: { merchant: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const { items, nextCursor } = toPage(rows, limit);
  return {
    items: items.map((row) => ({ ...presentDispute(row), merchant: row.merchant })),
    nextCursor,
  };
}
