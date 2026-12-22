import type {
  Analytics,
  CustomerRow,
  CustomersQuery,
  Overview,
  OverviewQuery,
  Page,
  PeriodTotals,
  RefundRow,
  RefundsQuery,
  TransactionDetail,
  TransactionFilters,
  TransactionRow,
  TransactionsQuery,
} from '@forgepay/contracts';
import { Prisma, type Customer, type Order, type Payment } from '@forgepay/db';
import { forScope, notFound, type Engine, type TenantScope } from './context.ts';
import { cursorFilter, toPage } from './paging.ts';
import { presentDispute } from './disputes.ts';
import { failureMessage, presentOrder, presentPayment, presentRefund } from './present.ts';

// Read-only questions the dashboard asks. Every number is worked out from the
// database when asked for.

const SUCCESSFUL = ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'];
const NEWEST = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

/** Matches text anywhere, taking % and _ literally instead of as wildcards. */
export const containing = (q = '') => ({
  contains: q.replace(/[\\%_]/g, '\\$&'),
  mode: 'insensitive' as const,
});

type Range = { from?: string | undefined; to?: string | undefined; timeZone: string };

/** Turns days in the viewer's time zone into exact moments, summer time included. */
export async function moments({ db }: Engine, { from, to, timeZone }: Range) {
  if (!from && !to) return {};
  const [row] = await db.$queryRaw<[{ start: Date | null; end: Date | null }]>`
    SELECT ${from ?? null}::date::timestamp AT TIME ZONE ${timeZone} AS start,
           (${to ?? null}::date + 1)::timestamp AT TIME ZONE ${timeZone} AS end`;
  return { ...(row.start && { gte: row.start }), ...(row.end && { lt: row.end }) };
}

type Figures = Omit<Overview, 'currency' | 'currencies'>;

/**
 * Totals for the payments that "whose" selects. It is raw SQL, which nothing
 * scopes by itself, so callers must name the merchant and mode there.
 */
export async function overviewOf(
  engine: Engine,
  whose: Prisma.Sql,
  currency: string,
  query: OverviewQuery,
): Promise<Figures> {
  const { db } = engine;
  const { from, to, timeZone } = query;
  const { gte: start, lt: end } = await moments(engine, query);
  const selected = Prisma.sql`${whose} AND currency = ${currency}
    AND "createdAt" >= ${start} AND "createdAt" < ${end}`;
  const day = Prisma.sql`("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone})::date`;
  const [totals, days, methods, refunds] = await Promise.all([
    db.$queryRaw<[{ volume: bigint; successful: number; failed: number; pending: number }]>`
      SELECT coalesce(sum("capturedAmount"), 0)::bigint AS volume,
             count(*) FILTER (WHERE status::text = ANY(${SUCCESSFUL}))::int AS successful,
             count(*) FILTER (WHERE status IN ('FAILED', 'EXPIRED'))::int AS failed,
             count(*) FILTER (WHERE status IN ('PENDING', 'AUTHORISED'))::int AS pending
      FROM payments WHERE ${selected}`,
    db.$queryRaw<{ date: string; volume: bigint; successful: number; refunded: bigint }[]>`
      WITH taken AS (
        SELECT ${day} AS day, sum("capturedAmount") AS volume, count(*) AS successful
        FROM payments WHERE ${selected} AND "capturedAmount" > 0 GROUP BY 1
      ), returned AS (
        SELECT ${day} AS day, sum(amount) AS refunded
        FROM refunds WHERE ${selected} AND status = 'SUCCEEDED' GROUP BY 1
      )
      SELECT to_char(d, 'YYYY-MM-DD') AS date, coalesce(volume, 0)::bigint AS volume,
             coalesce(successful, 0)::int AS successful, coalesce(refunded, 0)::bigint AS refunded
      FROM generate_series(${from}::date, ${to}::date, interval '1 day') AS d
      LEFT JOIN taken ON taken.day = d::date
      LEFT JOIN returned ON returned.day = d::date
      ORDER BY d`,
    db.$queryRaw<{ method: Payment['method']; volume: bigint; successful: number }[]>`
      SELECT method::text AS method, sum("capturedAmount")::bigint AS volume,
             count(*)::int AS successful
      FROM payments WHERE ${selected} AND "capturedAmount" > 0
      GROUP BY method ORDER BY volume DESC`,
    db.$queryRaw<[{ amount: bigint }]>`
      SELECT coalesce(sum(amount), 0)::bigint AS amount
      FROM refunds WHERE ${selected} AND status = 'SUCCEEDED'`,
  ]);

  const { volume, successful, failed, pending } = totals[0];
  return {
    volume: Number(volume),
    successful,
    failed,
    pending,
    refunded: Number(refunds[0].amount),
    successRate: rate(successful, failed),
    days: days.map((row) => ({
      ...row,
      volume: Number(row.volume),
      refunded: Number(row.refunded),
    })),
    methods: methods.map((row) => ({ ...row, volume: Number(row.volume) })),
  };
}

const rate = (successful: number, failed: number) =>
  successful + failed > 0 ? successful / (successful + failed) : null;

const belongsTo = ({ merchantId, mode }: TenantScope) =>
  Prisma.sql`"merchantId" = ${merchantId} AND mode = ${mode}::"Mode"`;

/** The currency to show, and every currency this merchant has used. */
async function currenciesOf(engine: Engine, scope: TenantScope, wanted: string | undefined) {
  const [merchant, used] = await Promise.all([
    engine.db.merchant.findUniqueOrThrow({ where: { id: scope.merchantId } }),
    forScope(engine, scope).payment.groupBy({ by: ['currency'], orderBy: { currency: 'asc' } }),
  ]);
  return {
    currency: wanted ?? merchant.defaultCurrency,
    currencies: [...new Set([merchant.defaultCurrency, ...used.map((row) => row.currency)])],
  };
}

export async function getOverview(
  engine: Engine,
  scope: TenantScope,
  query: OverviewQuery,
): Promise<Overview> {
  const { currency, currencies } = await currenciesOf(engine, scope, query.currency);
  const figures = await overviewOf(engine, belongsTo(scope), currency, query);
  return { currency, currencies, ...figures };
}

/** The same number of days, ending the day before the period starts. */
function periodBefore(from: string, to: string) {
  const DAY = 86_400_000;
  const length = Date.parse(to) - Date.parse(from) + DAY;
  const shift = (time: number) => new Date(time).toISOString().slice(0, 10);
  return { from: shift(Date.parse(from) - length), to: shift(Date.parse(from) - DAY) };
}

export async function getAnalytics(
  engine: Engine,
  scope: TenantScope,
  query: OverviewQuery,
): Promise<Analytics> {
  const { db } = engine;
  const { currency, currencies } = await currenciesOf(engine, scope, query.currency);
  const before = periodBefore(query.from, query.to);

  const totals = async (range: Range): Promise<PeriodTotals> => {
    const { gte: start, lt: end } = await moments(engine, range);
    const selected = Prisma.sql`p."merchantId" = ${scope.merchantId}
      AND p.mode = ${scope.mode}::"Mode" AND p.currency = ${currency}
      AND p."createdAt" >= ${start} AND p."createdAt" < ${end}`;
    const [[row], [returned]] = await Promise.all([
      db.$queryRaw<
        [{ volume: bigint; successful: number; failed: number; customers: number }]
      >`SELECT coalesce(sum(p."capturedAmount"), 0)::bigint AS volume,
               count(*) FILTER (WHERE p.status::text = ANY(${SUCCESSFUL}))::int AS successful,
               count(*) FILTER (WHERE p.status IN ('FAILED', 'EXPIRED'))::int AS failed,
               count(DISTINCT o."customerId") FILTER (WHERE p."capturedAmount" > 0)::int AS customers
        FROM payments p JOIN orders o ON o.id = p."orderId" WHERE ${selected}`,
      db.$queryRaw<[{ amount: bigint }]>`
        SELECT coalesce(sum(p.amount), 0)::bigint AS amount
        FROM refunds p WHERE ${selected} AND p.status = 'SUCCEEDED'`,
    ]);
    const { successful, failed, customers } = row;
    const volume = Number(row.volume);
    return {
      volume,
      successful,
      failed,
      customers,
      refunded: Number(returned.amount),
      successRate: rate(successful, failed),
      average: successful > 0 ? Math.round(volume / successful) : null,
    };
  };

  const { gte: start, lt: end } = await moments(engine, query);
  const inPeriod = Prisma.sql`${belongsTo(scope)} AND currency = ${currency}
    AND "createdAt" >= ${start} AND "createdAt" < ${end}`;
  const [current, previous, failures, hours] = await Promise.all([
    totals(query),
    totals({ ...before, timeZone: query.timeZone }),
    db.$queryRaw<{ code: string; count: number }[]>`
      SELECT CASE status WHEN 'EXPIRED' THEN 'expired' ELSE coalesce("failureCode", 'unknown') END
               AS code, count(*)::int AS count
      FROM payments WHERE ${inPeriod} AND status IN ('FAILED', 'EXPIRED')
      GROUP BY 1 ORDER BY count DESC, code`,
    db.$queryRaw<{ hour: number; payments: number; volume: bigint }[]>`
      SELECT h AS hour, count(p.id)::int AS payments,
             coalesce(sum(p."capturedAmount"), 0)::bigint AS volume
      FROM generate_series(0, 23) AS h
      LEFT JOIN (SELECT * FROM payments WHERE ${inPeriod} AND "capturedAmount" > 0) p
        ON extract(hour FROM p."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${query.timeZone}) = h
      GROUP BY h ORDER BY h`,
  ]);
  return {
    currency,
    currencies,
    current,
    previous: { ...previous, ...before },
    failures: failures.map(({ code, count }) => ({
      code,
      count,
      message: code === 'expired' ? 'It was not finished in time.' : failureMessage(code),
    })),
    hours: hours.map((row) => ({ ...row, volume: Number(row.volume) })),
  };
}

const withCustomer = { order: { include: { customer: true } } };
type PaymentWithOrder = Payment & { order: Order & { customer: Customer | null } };

const customerRef = (customer: Customer | null) =>
  customer && { id: customer.id, name: customer.name, email: customer.email };

const transactionRow = (payment: PaymentWithOrder): TransactionRow => ({
  ...presentPayment(payment),
  customer: customerRef(payment.order.customer),
  description: payment.order.description,
});

async function transactionWhere(engine: Engine, filters: TransactionFilters) {
  const { status, method, q } = filters;
  const createdAt = await moments(engine, filters);
  const contains = containing(q);
  const where: Prisma.PaymentWhereInput = {
    createdAt,
    ...(status && { status }),
    ...(method && { method }),
    ...(q && {
      OR: [
        { id: q },
        { orderId: q },
        { order: { receipt: contains } },
        { order: { description: contains } },
        { order: { customer: { email: contains } } },
        { order: { customer: { name: contains } } },
      ],
    }),
  };
  return where;
}

export async function listTransactions(
  engine: Engine,
  scope: TenantScope,
  query: TransactionsQuery,
): Promise<Page<TransactionRow>> {
  const { limit, cursor, ...filters } = query;
  const rows = await forScope(engine, scope).payment.findMany({
    where: { AND: [await transactionWhere(engine, filters), cursorFilter(cursor)] },
    include: withCustomer,
    orderBy: NEWEST,
    take: limit + 1,
  });
  const { items, nextCursor } = toPage(rows, limit);
  return { items: items.map(transactionRow), nextCursor };
}

/** Yields matching payments in batches, so a long export never fills the memory. */
export async function* exportTransactions(
  engine: Engine,
  scope: TenantScope,
  filters: TransactionFilters,
): AsyncGenerator<TransactionRow[]> {
  let cursor: string | undefined;
  do {
    const page = await listTransactions(engine, scope, { ...filters, limit: 500, cursor });
    yield page.items;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
}

export async function getTransaction(
  engine: Engine,
  scope: TenantScope,
  id: string,
): Promise<TransactionDetail> {
  const payment = await forScope(engine, scope).payment.findUnique({
    where: { id },
    include: {
      ...withCustomer,
      statusChanges: { orderBy: { sequence: 'asc' } },
      refunds: { orderBy: { createdAt: 'asc' } },
      disputes: true,
      ledgerTransactions: {
        orderBy: { createdAt: 'asc' },
        include: { entries: { include: { account: true }, orderBy: { direction: 'asc' } } },
      },
    },
  });
  if (!payment) throw notFound('Payment');
  return {
    ...transactionRow(payment),
    instrument:
      engine.providers.SANDBOX.instruments.find((i) => i.id === payment.instrument)?.label ??
      payment.instrument,
    providerReference: payment.providerReference,
    order: presentOrder(payment.order),
    history: payment.statusChanges.map((change) => ({
      from: change.fromStatus,
      to: change.toStatus,
      cause: change.cause,
      at: change.createdAt.toISOString(),
    })),
    refunds: payment.refunds.map(presentRefund),
    dispute: payment.disputes[0] ? presentDispute(payment.disputes[0]) : null,
    ledger: payment.ledgerTransactions.map((transaction) => ({
      id: transaction.id,
      kind: transaction.kind,
      at: transaction.createdAt.toISOString(),
      entries: transaction.entries.map(({ account, direction, amount }) => ({
        account: account.type,
        direction,
        amount: Number(amount),
      })),
    })),
  };
}

export async function listRefunds(
  engine: Engine,
  scope: TenantScope,
  { limit, cursor, status }: RefundsQuery,
): Promise<Page<RefundRow>> {
  const rows = await forScope(engine, scope).refund.findMany({
    where: { AND: [status ? { status } : {}, cursorFilter(cursor)] },
    include: { payment: { include: withCustomer } },
    orderBy: NEWEST,
    take: limit + 1,
  });
  const { items, nextCursor } = toPage(rows, limit);
  return {
    items: items.map((refund) => ({
      ...presentRefund(refund),
      customer: customerRef(refund.payment.order.customer),
    })),
    nextCursor,
  };
}

export async function listCustomers(
  engine: Engine,
  scope: TenantScope,
  { limit, cursor, q }: CustomersQuery,
): Promise<Page<CustomerRow>> {
  const contains = containing(q);
  const rows = await forScope(engine, scope).customer.findMany({
    where: {
      AND: [q ? { OR: [{ name: contains }, { email: contains }] } : {}, cursorFilter(cursor)],
    },
    orderBy: NEWEST,
    take: limit + 1,
  });
  const { items, nextCursor } = toPage(rows, limit);
  const totals = await engine.db.$queryRaw<
    { customerId: string; currency: string; payments: number; amount: bigint }[]
  >`
    SELECT orders."customerId", payments.currency, count(*)::int AS payments,
           sum(payments."capturedAmount" - payments."refundedAmount")::bigint AS amount
    FROM payments JOIN orders ON orders.id = payments."orderId"
    WHERE payments."merchantId" = ${scope.merchantId} AND payments.mode = ${scope.mode}::"Mode"
      AND payments."capturedAmount" > 0
      AND orders."customerId" = ANY(${items.map((customer) => customer.id)})
    GROUP BY 1, 2 ORDER BY 2`;
  return {
    items: items.map((customer) => {
      const own = totals.filter((row) => row.customerId === customer.id);
      return {
        id: customer.id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        payments: own.reduce((sum, row) => sum + row.payments, 0),
        paid: own.map(({ currency, amount }) => ({ currency, amount: Number(amount) })),
        createdAt: customer.createdAt.toISOString(),
      };
    }),
    nextCursor,
  };
}
