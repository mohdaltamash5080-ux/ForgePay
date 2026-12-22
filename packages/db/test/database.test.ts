import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, forTenant, newId, Prisma, TENANT_MODELS } from '../src/index.ts';
import type { Database, TenantDatabase, TenantScope } from '../src/index.ts';
import { prepareTestDatabase } from '../src/testing.ts';

let db: Database;
let alpha: TenantScope;
let beta: TenantScope;
let alphaDb: TenantDatabase;
let betaDb: TenantDatabase;

const inOneHour = () => new Date(Date.now() + 3_600_000);

async function createOrder(scope: TenantScope, amount = 49_900n) {
  return db.order.create({
    data: { id: newId('order'), ...scope, amount, currency: 'INR', expiresAt: inOneHour() },
  });
}

function paymentData(scope: TenantScope, orderId: string, amount = 49_900n) {
  return {
    id: newId('payment'),
    ...scope,
    orderId,
    amount,
    currency: 'INR',
    method: 'UPI' as const,
    instrument: 'upi_success',
    expiresAt: inOneHour(),
  };
}

beforeAll(async () => {
  db = createDatabase(await prepareTestDatabase('db'));
  const [a, b] = await Promise.all(
    ['Alpha', 'Beta'].map((name) => db.merchant.create({ data: { id: newId('merchant'), name } })),
  );
  alpha = { merchantId: a!.id, mode: 'TEST' };
  beta = { merchantId: b!.id, mode: 'TEST' };
  alphaDb = forTenant(db, alpha);
  betaDb = forTenant(db, beta);
});

afterAll(() => db?.$disconnect());

describe('money rules', () => {
  it('rejects zero and negative amounts', async () => {
    await expect(createOrder(alpha, 0n)).rejects.toThrow(/orders_amount_positive/);
    await expect(createOrder(alpha, -5n)).rejects.toThrow(/orders_amount_positive/);
  });

  it('allows a retry after failure but only one successful payment per order', async () => {
    const order = await createOrder(alpha);
    await db.payment.create({ data: { ...paymentData(alpha, order.id), status: 'FAILED' } });
    const captured = { status: 'CAPTURED' as const, capturedAmount: 49_900n };
    await db.payment.create({ data: { ...paymentData(alpha, order.id), ...captured } });
    await expect(
      db.payment.create({ data: { ...paymentData(alpha, order.id), ...captured } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('lets only one of ten simultaneous captures win', async () => {
    const order = await createOrder(alpha);
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        db.payment.create({
          data: { ...paymentData(alpha, order.id), status: 'CAPTURED', capturedAmount: 49_900n },
        }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('refuses refunds larger than the captured amount', async () => {
    const order = await createOrder(alpha);
    const payment = await db.payment.create({
      data: { ...paymentData(alpha, order.id), status: 'CAPTURED', capturedAmount: 49_900n },
    });
    await expect(
      db.payment.update({ where: { id: payment.id }, data: { refundPendingAmount: 49_901n } }),
    ).rejects.toThrow(/payments_returns_within_capture/);
    // A dispute and a refund together must not pass it either.
    await expect(
      db.payment.update({
        where: { id: payment.id },
        data: { refundPendingAmount: 20_000n, disputedAmount: 30_000n },
      }),
    ).rejects.toThrow(/payments_returns_within_capture/);
  });

  it('refuses a status that disagrees with the money totals', async () => {
    const order = await createOrder(alpha);
    await expect(
      db.payment.create({ data: { ...paymentData(alpha, order.id), status: 'CAPTURED' } }),
    ).rejects.toThrow(/payments_status_matches_totals/);
  });
});

describe('ledger', () => {
  const accounts: Record<string, string> = {};

  beforeAll(async () => {
    for (const type of ['PROVIDER_CLEARING', 'MERCHANT_BALANCE'] as const) {
      const id = newId('ledgerAccount');
      accounts[type] = id;
      await db.ledgerAccount.create({ data: { id, ...alpha, type, currency: 'INR' } });
    }
  });

  const entry = (type: string, direction: 'DEBIT' | 'CREDIT', amount: bigint) => ({
    id: newId('ledgerEntry'),
    accountId: accounts[type]!,
    direction,
    amount,
    currency: 'INR',
  });

  const post = (entries: ReturnType<typeof entry>[]) =>
    db.$transaction(async (tx) => {
      const transactionId = newId('ledgerTransaction');
      await tx.ledgerTransaction.create({
        data: { id: transactionId, ...alpha, kind: 'CAPTURE', description: 'test' },
      });
      await tx.ledgerEntry.createMany({
        data: entries.map((e) => ({ ...e, ...alpha, transactionId })),
      });
      return transactionId;
    });

  it('accepts a balanced transaction', async () => {
    await expect(
      post([entry('PROVIDER_CLEARING', 'DEBIT', 500n), entry('MERCHANT_BALANCE', 'CREDIT', 500n)]),
    ).resolves.toMatch(/^ltx_/);
  });

  it('rolls back an unbalanced or empty transaction', async () => {
    const before = await db.ledgerTransaction.count();
    await expect(
      post([entry('PROVIDER_CLEARING', 'DEBIT', 500n), entry('MERCHANT_BALANCE', 'CREDIT', 499n)]),
    ).rejects.toThrow(/does not balance/);
    await expect(post([])).rejects.toThrow(/does not balance/);
    expect(await db.ledgerTransaction.count()).toBe(before);
  });

  it('cannot be edited, deleted or emptied', async () => {
    const id = await post([
      entry('PROVIDER_CLEARING', 'DEBIT', 700n),
      entry('MERCHANT_BALANCE', 'CREDIT', 700n),
    ]);
    const where = { transactionId: id };
    await expect(db.ledgerEntry.updateMany({ where, data: { amount: 1n } })).rejects.toThrow(
      /append-only/,
    );
    await expect(db.ledgerEntry.deleteMany({ where })).rejects.toThrow(/append-only/);
    await expect(db.$executeRaw`TRUNCATE ledger_entries`).rejects.toThrow(/append-only/);
  });

  it('keeps the audit log append-only', async () => {
    const log = await db.auditLog.create({ data: { id: newId('auditLog'), action: 'test' } });
    await expect(db.auditLog.delete({ where: { id: log.id } })).rejects.toThrow(/append-only/);
  });
});

describe('merchant isolation', () => {
  it('covers every model that has a merchant and a mode', () => {
    const expected = Object.values(Prisma.ModelName).filter((name) => {
      const fields = Object.keys(
        (Prisma as unknown as Record<string, object>)[`${name}ScalarFieldEnum`] ?? {},
      );
      return fields.includes('merchantId') && fields.includes('mode');
    });
    expect([...TENANT_MODELS].sort()).toEqual(expected.sort());
  });

  it("hides another merchant's records from every kind of read", async () => {
    const order = await createOrder(alpha);
    const where = { id: order.id };
    expect(await alphaDb.order.findUnique({ where })).not.toBeNull();
    expect(await betaDb.order.findUnique({ where })).toBeNull();
    expect(await betaDb.order.findFirst({ where })).toBeNull();
    expect(await betaDb.order.findMany({ where })).toEqual([]);
    expect(await betaDb.order.count({ where })).toBe(0);
    expect(await betaDb.order.findMany({ where: { OR: [where, { amount: { gt: 0n } }] } })).toEqual(
      [],
    );
  });

  it("cannot change or delete another merchant's records", async () => {
    const order = await createOrder(alpha);
    const where = { id: order.id };
    await expect(betaDb.order.update({ where, data: { receipt: 'x' } })).rejects.toMatchObject({
      code: 'P2025',
    });
    expect(await betaDb.order.updateMany({ where, data: { receipt: 'x' } })).toEqual({ count: 0 });
    await expect(betaDb.order.delete({ where })).rejects.toMatchObject({ code: 'P2025' });
    expect((await db.order.findUniqueOrThrow({ where })).receipt).toBeNull();
  });

  it('refuses to write under another merchant or mode', async () => {
    const data = {
      id: newId('customer'),
      email: 'a@b.test',
      merchantId: alpha.merchantId,
      mode: 'TEST' as const,
    };
    await expect(betaDb.customer.create({ data })).rejects.toThrow(/does not match/);
    await expect(alphaDb.customer.create({ data: { ...data, mode: 'LIVE' } })).rejects.toThrow(
      /does not match/,
    );
  });

  it('refuses unscoped models and operations it does not know', async () => {
    await expect(alphaDb.user.findMany()).rejects.toThrow(/not merchant data/);
  });

  it("has foreign keys that block links to another merchant's or mode's order", async () => {
    const order = await createOrder(alpha);
    await expect(db.payment.create({ data: paymentData(beta, order.id) })).rejects.toMatchObject({
      code: 'P2003',
    });
    await expect(
      db.payment.create({ data: paymentData({ ...alpha, mode: 'LIVE' }, order.id) }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
});
