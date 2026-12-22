import type { AdminRiskFlagRow, Page, RiskFlagsQuery, RiskRule } from '@forgepay/contracts';
import { newId } from '@forgepay/db';
import { EngineError, notFound, type Engine } from './context.ts';
import { cursorFilter, toPage } from './paging.ts';

// Three simple rules that look for patterns people should check. A flag blocks
// nothing: a program that punishes on suspicion would hurt honest customers.

const FAILURES_IN_AN_HOUR = 5;
const TIMES_THE_USUAL = 5;
const USUAL_NEEDS_PAYMENTS = 10;
const REFUNDS_IN_A_DAY = 5;

type Found = {
  merchantId: string;
  mode: 'TEST' | 'LIVE';
  paymentId: string;
  at: Date;
  detail: string;
};

/**
 * Looks at payments changed since the given moment. Safe to repeat and to run in
 * several workers at once: the database accepts each payment and rule only once.
 */
export async function scanForRisk({ db }: Engine, since: Date): Promise<number> {
  const [failures, large, refunds] = await Promise.all([
    // Someone trying one card after another. Flags the fifth failure, not each one.
    db.$queryRaw<Found[]>`
      WITH failed AS (
        SELECT p.id, p."merchantId", p.mode, p."createdAt", o."customerId",
               count(*) OVER (
                 PARTITION BY p."merchantId", p.mode, o."customerId" ORDER BY p."createdAt"
                 RANGE BETWEEN interval '1 hour' PRECEDING AND CURRENT ROW
               ) AS recent
        FROM payments p JOIN orders o ON o.id = p."orderId"
        WHERE p.status = 'FAILED' AND o."customerId" IS NOT NULL
          AND p."createdAt" >= ${since}::timestamp - interval '1 hour'
      )
      SELECT "merchantId", mode::text AS mode, id AS "paymentId", "createdAt" AS at,
             ${`${FAILURES_IN_AN_HOUR} payments by one customer failed within an hour`} AS detail
      FROM failed WHERE recent = ${FAILURES_IN_AN_HOUR} AND "createdAt" >= ${since}`,

    // Far more than this merchant normally takes.
    db.$queryRaw<Found[]>`
      SELECT p."merchantId", p.mode::text AS mode, p.id AS "paymentId", p."createdAt" AS at,
             round(p."capturedAmount" / usual.average, 1)::text
               || ' times this business''s usual payment' AS detail
      FROM payments p CROSS JOIN LATERAL (
        SELECT avg(b."capturedAmount") AS average, count(*) AS payments FROM payments b
        WHERE b."merchantId" = p."merchantId" AND b.mode = p.mode AND b.currency = p.currency
          AND b."capturedAmount" > 0 AND b."createdAt" < p."createdAt"
          AND b."createdAt" >= p."createdAt" - interval '30 days'
      ) usual
      WHERE p."capturedAmount" > 0 AND p."createdAt" >= ${since}
        AND usual.payments >= ${USUAL_NEEDS_PAYMENTS}
        AND p."capturedAmount" >= usual.average * ${TIMES_THE_USUAL}`,

    // Many refunds in a day can mean a stolen login, or a business in trouble.
    db.$queryRaw<Found[]>`
      WITH returned AS (
        SELECT r."merchantId", r.mode, r."paymentId", r."createdAt",
               count(*) OVER (
                 PARTITION BY r."merchantId", r.mode ORDER BY r."createdAt"
                 RANGE BETWEEN interval '1 day' PRECEDING AND CURRENT ROW
               ) AS recent
        FROM refunds r
        WHERE r.status = 'SUCCEEDED' AND r."createdAt" >= ${since}::timestamp - interval '1 day'
      )
      SELECT "merchantId", mode::text AS mode, "paymentId", "createdAt" AS at,
             ${`${REFUNDS_IN_A_DAY} refunds within a day`} AS detail
      FROM returned WHERE recent = ${REFUNDS_IN_A_DAY} AND "createdAt" >= ${since}`,
  ]);

  const flags = (rule: RiskRule, found: Found[]) =>
    found.map(({ at, ...row }) => ({ id: newId('riskFlag'), rule, createdAt: at, ...row }));
  const { count } = await db.riskFlag.createMany({
    data: [
      ...flags('MANY_FAILURES', failures),
      ...flags('LARGE_PAYMENT', large),
      ...flags('MANY_REFUNDS', refunds),
    ],
    skipDuplicates: true,
  });
  return count;
}

export async function listRiskFlags(
  { db }: Engine,
  { status, limit, cursor }: RiskFlagsQuery,
): Promise<Page<AdminRiskFlagRow>> {
  const rows = await db.riskFlag.findMany({
    where: { ...(status && { status }), ...cursorFilter(cursor) },
    include: { merchant: { select: { id: true, name: true } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const { items, nextCursor } = toPage(rows, limit);
  return {
    items: items.map((flag) => ({
      id: flag.id,
      rule: flag.rule as RiskRule,
      detail: flag.detail,
      paymentId: flag.paymentId,
      status: flag.status,
      note: flag.note,
      createdAt: flag.createdAt.toISOString(),
      resolvedAt: flag.resolvedAt?.toISOString() ?? null,
      merchant: flag.merchant,
    })),
    nextCursor,
  };
}

export async function resolveRiskFlag(
  { db, clock }: Engine,
  id: string,
  outcome: 'CLEARED' | 'CONFIRMED',
  note: string,
) {
  const { count } = await db.riskFlag.updateMany({
    where: { id, status: 'OPEN' },
    data: { status: outcome, note, resolvedAt: clock() },
  });
  const flag = await db.riskFlag.findUnique({ where: { id } });
  if (!flag) throw notFound('Risk flag');
  if (count === 0) throw new EngineError('ALREADY_DECIDED', 'This flag has already been decided.');
  return flag;
}
