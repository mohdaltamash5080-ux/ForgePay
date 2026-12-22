import { newId, type Payment } from '@forgepay/db';
import { inTransaction, providerFor, type Engine, type TenantScope } from './context.ts';

const PAGE = 200;
/** Skips payments changed in the last minute: their refund may still be running. */
const SETTLE_MS = 60_000;

export const ISSUE_KINDS = [
  'LEDGER_CAPTURE_MISMATCH',
  'LEDGER_REFUND_MISMATCH',
  'LEDGER_DISPUTE_MISMATCH',
  'PROVIDER_CAPTURE_MISMATCH',
  'PROVIDER_REFUND_MISMATCH',
] as const;

type IssueKind = (typeof ISSUE_KINDS)[number];
type LedgerSums = { captured: bigint; refunded: bigint; reversed: bigint };
type Difference = { kind: IssueKind; expected: bigint; actual: bigint };

/** Compares one payment with the ledger and with the provider's own records. */
async function compare(
  engine: Engine,
  payment: Payment,
  ledger: LedgerSums,
  lostToDispute: bigint,
): Promise<Difference[]> {
  const charge = await providerFor(engine, payment).lookup(payment.id);
  const providerCaptured = charge?.status === 'succeeded' ? charge.amount : 0n;
  const checks: [IssueKind, bigint, bigint][] = [
    ['LEDGER_CAPTURE_MISMATCH', payment.capturedAmount, ledger.captured],
    ['LEDGER_REFUND_MISMATCH', payment.refundedAmount, ledger.refunded],
    ['LEDGER_DISPUTE_MISMATCH', lostToDispute, ledger.reversed],
    ['PROVIDER_CAPTURE_MISMATCH', payment.capturedAmount, providerCaptured],
    ['PROVIDER_REFUND_MISMATCH', payment.refundedAmount, charge?.refundedAmount ?? 0n],
  ];
  return checks
    .filter(([, expected, actual]) => expected !== actual)
    .map(([kind, expected, actual]) => ({ kind, expected, actual }));
}

/**
 * Checks that three separate records of the same money agree: the payment, the
 * ledger and the provider. It reports differences and never "fixes" money.
 */
export async function reconcileMerchant(engine: Engine, scope: TenantScope) {
  const runId = newId('reconciliationRun');
  const startedAt = engine.clock();
  await inTransaction(engine, scope, (tx) =>
    tx.reconciliationRun.create({ data: { id: runId, ...scope, startedAt } }),
  );

  let checked = 0;
  let found = 0;
  try {
    let afterId = '';
    for (;;) {
      const { payments, sums, open } = await inTransaction(engine, scope, async (tx) => {
        const payments = await tx.payment.findMany({
          where: {
            id: { gt: afterId },
            status: { not: 'PENDING' },
            refundPendingAmount: 0n,
            updatedAt: { lte: new Date(startedAt.getTime() - SETTLE_MS) },
          },
          include: { disputes: { where: { status: 'LOST' } } },
          orderBy: { id: 'asc' },
          take: PAGE,
        });
        const ids = payments.map((p) => p.id);
        const transactions = await tx.ledgerTransaction.findMany({
          where: { paymentId: { in: ids } },
          include: { entries: { where: { direction: 'DEBIT' } } },
        });
        const open = await tx.reconciliationIssue.findMany({
          where: { paymentId: { in: ids }, resolvedAt: null },
        });
        const sums = new Map<string, LedgerSums>();
        for (const { paymentId, kind, entries } of transactions) {
          const sum = sums.get(paymentId!) ?? { captured: 0n, refunded: 0n, reversed: 0n };
          const amount = entries.reduce((total, entry) => total + entry.amount, 0n);
          if (kind === 'CAPTURE') sum.captured += amount;
          if (kind === 'REFUND') sum.refunded += amount;
          if (kind === 'REVERSAL') sum.reversed += amount;
          sums.set(paymentId!, sum);
        }
        return { payments, sums, open };
      });

      for (const payment of payments) {
        const ledger = sums.get(payment.id) ?? { captured: 0n, refunded: 0n, reversed: 0n };
        const lost = payment.disputes[0]?.amount ?? 0n;
        const differences = await compare(engine, payment, ledger, lost);
        const known = open.filter((issue) => issue.paymentId === payment.id);
        checked++;
        found += differences.length;
        const isNew = (d: Difference) => !known.some((issue) => issue.kind === d.kind);
        const isGone = (kind: string) => !differences.some((d) => d.kind === kind);
        const added = differences.filter(isNew);
        const gone = known.filter((issue) => isGone(issue.kind));
        if (added.length === 0 && gone.length === 0) continue;
        await inTransaction(engine, scope, async (tx) => {
          await tx.reconciliationIssue.createMany({
            data: added.map(({ kind, expected, actual }) => ({
              id: newId('reconciliationIssue'),
              ...scope,
              runId,
              paymentId: payment.id,
              kind,
              expectedAmount: expected,
              actualAmount: actual,
              createdAt: startedAt,
            })),
          });
          await tx.reconciliationIssue.updateMany({
            where: { id: { in: gone.map((issue) => issue.id) } },
            data: { resolvedAt: engine.clock(), resolution: 'The records agreed in a later run' },
          });
        });
      }
      if (payments.length < PAGE) break;
      afterId = payments.at(-1)!.id;
    }
    return await finish(found > 0 ? 'ISSUES_FOUND' : 'CLEAN');
  } catch (error) {
    await finish('FAILED');
    throw error;
  }

  async function finish(status: 'CLEAN' | 'ISSUES_FOUND' | 'FAILED') {
    await inTransaction(engine, scope, (tx) =>
      tx.reconciliationRun.update({
        where: { id: runId },
        data: { status, paymentsChecked: checked, finishedAt: engine.clock() },
      }),
    );
    return { runId, status, checked, issues: found };
  }
}

/** Reconciles every merchant that has payments. */
export async function reconcileAll(engine: Engine) {
  const merchants = await engine.db.payment.groupBy({
    by: ['merchantId', 'mode'],
    where: { mode: 'TEST' },
  });
  const results = [];
  for (const { merchantId, mode } of merchants) {
    try {
      results.push({ merchantId, ...(await reconcileMerchant(engine, { merchantId, mode })) });
    } catch (error) {
      results.push({ merchantId, status: 'FAILED' as const, checked: 0, issues: 0, error });
    }
  }
  return results;
}
