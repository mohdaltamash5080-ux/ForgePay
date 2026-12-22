import type {
  AdminMerchantDetail,
  AdminMerchantRow,
  AdminMerchantsQuery,
  AdminOverview,
  AuditLogRow,
  AuditLogsQuery,
  OverviewQuery,
  Page,
  SystemHealth,
} from '@forgepay/contracts';
import { Prisma, type Merchant } from '@forgepay/db';
import { notFound, type Engine } from './context.ts';
import { containing, moments, overviewOf } from './dashboard.ts';
import { getMerchantBalances } from './ledger.ts';
import { cursorFilter, toPage } from './paging.ts';

// Questions about the whole platform, for administrators only. These see every
// merchant's data on purpose, so nothing here may be used by merchant routes.

const DAY = 86_400_000;
const MODE = 'TEST';

export async function getPlatformOverview(
  engine: Engine,
  query: OverviewQuery,
): Promise<AdminOverview> {
  const { db } = engine;
  const used = await db.payment.groupBy({
    by: ['currency'],
    where: { mode: MODE },
    orderBy: { currency: 'asc' },
  });
  const currencies = used.length > 0 ? used.map((row) => row.currency) : ['INR'];
  const currency =
    query.currency ?? (currencies.includes('INR') ? 'INR' : (currencies[0] ?? 'INR'));
  const everyone = Prisma.sql`mode = ${MODE}::"Mode"`;
  const { gte: start, lt: end } = await moments(engine, query);
  const [figures, byStatus, openDisputes, openRiskFlags, top] = await Promise.all([
    overviewOf(engine, everyone, currency, query),
    db.merchant.groupBy({ by: ['status'], _count: true }),
    db.dispute.count({ where: { status: 'OPEN' } }),
    db.riskFlag.count({ where: { status: 'OPEN' } }),
    db.$queryRaw<{ id: string; name: string; volume: bigint; payments: number }[]>`
      SELECT m.id, m.name, sum(p."capturedAmount")::bigint AS volume, count(*)::int AS payments
      FROM payments p JOIN merchants m ON m.id = p."merchantId"
      WHERE p.mode = ${MODE}::"Mode" AND p.currency = ${currency} AND p."capturedAmount" > 0
        AND p."createdAt" >= ${start} AND p."createdAt" < ${end}
      GROUP BY m.id ORDER BY volume DESC, m.id LIMIT 5`,
  ]);
  const count = (status: Merchant['status']) =>
    byStatus.find((row) => row.status === status)?._count ?? 0;
  return {
    ...figures,
    currency,
    currencies,
    merchants: { active: count('ACTIVE'), suspended: count('SUSPENDED') },
    openDisputes,
    openRiskFlags,
    topMerchants: top.map((row) => ({ ...row, volume: Number(row.volume) })),
  };
}

async function describeMerchants(engine: Engine, merchants: Merchant[]) {
  const { db, clock } = engine;
  const merchantId = { in: merchants.map(({ id }) => id) };
  const since = new Date(clock().getTime() - 30 * DAY);
  const [sums, disputes, flags] = await Promise.all([
    db.payment.groupBy({
      by: ['merchantId', 'currency'],
      where: { merchantId, mode: MODE, capturedAmount: { gt: 0 }, createdAt: { gte: since } },
      _sum: { capturedAmount: true },
      _count: true,
      orderBy: { currency: 'asc' },
    }),
    db.dispute.groupBy({
      by: ['merchantId'],
      where: { merchantId, status: 'OPEN' },
      _count: true,
    }),
    db.riskFlag.groupBy({
      by: ['merchantId'],
      where: { merchantId, status: 'OPEN' },
      _count: true,
    }),
  ]);
  return merchants.map(({ id, name, status, createdAt }): AdminMerchantRow => {
    const own = sums.filter((row) => row.merchantId === id);
    return {
      id,
      name,
      status,
      createdAt: createdAt.toISOString(),
      payments: own.reduce((total, row) => total + row._count, 0),
      volume: own.map(({ currency, _sum }) => ({
        currency,
        amount: Number(_sum.capturedAmount ?? 0n),
      })),
      openDisputes: disputes.find((row) => row.merchantId === id)?._count ?? 0,
      openRiskFlags: flags.find((row) => row.merchantId === id)?._count ?? 0,
    };
  });
}

export async function listMerchants(
  engine: Engine,
  { q, status, limit, cursor }: AdminMerchantsQuery,
): Promise<Page<AdminMerchantRow>> {
  const contains = containing(q);
  const rows = await engine.db.merchant.findMany({
    where: {
      AND: [
        status ? { status } : {},
        q
          ? {
              OR: [
                { id: q },
                { name: contains },
                { members: { some: { user: { email: contains } } } },
              ],
            }
          : {},
        cursorFilter(cursor),
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const { items, nextCursor } = toPage(rows, limit);
  return { items: await describeMerchants(engine, items), nextCursor };
}

export async function getMerchantForAdmin(
  engine: Engine,
  id: string,
): Promise<AdminMerchantDetail> {
  const merchant = await engine.db.merchant.findUnique({
    where: { id },
    include: {
      members: {
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'asc' },
      },
      _count: {
        select: {
          apiKeys: { where: { revokedAt: null } },
          webhookEndpoints: { where: { disabledAt: null } },
        },
      },
    },
  });
  if (!merchant) throw notFound('Merchant');
  const [[row], balances] = await Promise.all([
    describeMerchants(engine, [merchant]),
    getMerchantBalances(engine, { merchantId: id, mode: MODE }),
  ]);
  return {
    ...row!,
    suspendedAt: merchant.suspendedAt?.toISOString() ?? null,
    suspensionReason: merchant.suspensionReason,
    members: merchant.members.map(({ user, role }) => ({ ...user, role })),
    balances: Object.entries(balances).map(([currency, amount]) => ({
      currency,
      amount: Number(amount),
    })),
    apiKeys: merchant._count.apiKeys,
    webhooks: merchant._count.webhookEndpoints,
  };
}

export async function listAuditLogs(
  { db }: Engine,
  { action, q, limit, cursor }: AuditLogsQuery,
): Promise<Page<AuditLogRow>> {
  const rows = await db.auditLog.findMany({
    where: {
      AND: [
        action ? { action: { startsWith: action.replaceAll('_', '\\_') } } : {},
        q
          ? {
              OR: [
                { merchantId: q },
                { targetId: q },
                { actorId: q },
                { actor: { email: q.toLowerCase() } },
              ],
            }
          : {},
        cursorFilter(cursor),
      ],
    },
    include: {
      actor: { select: { id: true, name: true, email: true } },
      merchant: { select: { id: true, name: true } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const { items, nextCursor } = toPage(rows, limit);
  return {
    items: items.map((log) => ({
      id: log.id,
      action: log.action,
      actor: log.actor,
      merchant: log.merchant,
      targetType: log.targetType,
      targetId: log.targetId,
      ipAddress: log.ipAddress,
      metadata: log.metadata as Record<string, unknown>,
      createdAt: log.createdAt.toISOString(),
    })),
    nextCursor,
  };
}

/** The part of the health page that the database can answer. */
export async function getWorkload({
  db,
  clock,
}: Engine): Promise<Pick<SystemHealth, 'webhooks' | 'pendingPayments' | 'reconciliation'>> {
  const now = clock().getTime();
  const [waiting, overdue, gaveUpLastDay, pendingPayments, lastRun, issues] = await Promise.all([
    db.webhookDelivery.count({ where: { status: 'PENDING' } }),
    db.webhookDelivery.count({
      where: { status: 'PENDING', scheduledFor: { lt: new Date(now - 60_000) } },
    }),
    db.webhookDelivery.count({
      where: { status: 'DEAD', finishedAt: { gte: new Date(now - DAY) } },
    }),
    db.payment.count({ where: { status: 'PENDING' } }),
    db.reconciliationRun.findFirst({ orderBy: [{ startedAt: 'desc' }, { id: 'desc' }] }),
    db.reconciliationIssue.findMany({
      where: { resolvedAt: null },
      include: { merchant: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ]);
  return {
    webhooks: { waiting, overdue, gaveUpLastDay },
    pendingPayments,
    reconciliation: {
      lastRunAt: lastRun?.startedAt.toISOString() ?? null,
      lastStatus: lastRun?.status ?? null,
      openIssues: issues.map((issue) => ({
        id: issue.id,
        kind: issue.kind,
        paymentId: issue.paymentId,
        expected: issue.expectedAmount === null ? null : Number(issue.expectedAmount),
        actual: issue.actualAmount === null ? null : Number(issue.actualAmount),
        createdAt: issue.createdAt.toISOString(),
        merchant: issue.merchant,
      })),
    },
  };
}
