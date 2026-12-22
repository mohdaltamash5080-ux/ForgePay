import type { LedgerAccountType, LedgerLine } from '@forgepay/core';
import { newId, type Payment, type Refund } from '@forgepay/db';
import { inTransaction, type Engine, type TenantScope, type Tx } from './context.ts';

type Posting = {
  kind: 'CAPTURE' | 'REFUND' | 'REVERSAL';
  payment: Payment;
  refund?: Refund;
  lines: LedgerLine[];
  now: Date;
};

/** Writes one balanced ledger transaction. The database re-checks the balance. */
export async function postToLedger(tx: Tx, scope: TenantScope, posting: Posting) {
  const { kind, payment, refund, lines, now } = posting;
  const { currency } = payment;

  const types: LedgerAccountType[] = ['PROVIDER_CLEARING', 'MERCHANT_BALANCE'];
  await tx.ledgerAccount.createMany({
    data: types.map((type) => ({ id: newId('ledgerAccount'), ...scope, type, currency })),
    skipDuplicates: true,
  });
  const accounts = await tx.ledgerAccount.findMany({ where: { currency } });
  const accountId = (type: LedgerAccountType) => {
    const account = accounts.find((a) => a.type === type);
    if (!account) throw new Error(`Ledger account ${type} is missing`);
    return account.id;
  };

  const transactionId = newId('ledgerTransaction');
  await tx.ledgerTransaction.create({
    data: {
      id: transactionId,
      ...scope,
      kind,
      paymentId: payment.id,
      refundId: refund?.id ?? null,
      description:
        kind === 'REVERSAL'
          ? `Lost dispute for ${payment.id}`
          : refund
            ? `Refund ${refund.id}`
            : `Capture of ${payment.id}`,
      createdAt: now,
    },
  });
  await tx.ledgerEntry.createMany({
    data: lines.map((line) => ({
      id: newId('ledgerEntry'),
      ...scope,
      transactionId,
      accountId: accountId(line.account),
      direction: line.direction,
      amount: line.amount,
      currency,
      createdAt: now,
    })),
  });
}

/** What ForgePay owes the merchant, per currency, added up from the ledger. */
export async function getMerchantBalances(engine: Engine, scope: TenantScope) {
  return inTransaction(engine, scope, async (tx) => {
    const rows = await tx.ledgerEntry.groupBy({
      by: ['currency', 'direction'],
      where: { account: { type: 'MERCHANT_BALANCE' } },
      _sum: { amount: true },
    });
    const balances: Record<string, bigint> = {};
    for (const { currency, direction, _sum } of rows) {
      const amount = _sum.amount ?? 0n;
      balances[currency] = (balances[currency] ?? 0n) + (direction === 'CREDIT' ? amount : -amount);
    }
    return balances;
  });
}
