import { canTransition, PAYMENT_STATUSES } from '@forgepay/core';
import { createDatabase, newId, type Database, type TenantScope } from '@forgepay/db';
import { prepareTestDatabase } from '@forgepay/db/testing';
import { createProviders } from '@forgepay/providers';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cancelPayment,
  cleanUp,
  createCheckoutSession,
  createOrder,
  createPaymentLink,
  createRefund,
  getMerchantBalances,
  getOrder,
  getPayment,
  getPaymentLink,
  getPublicPaymentLink,
  listPayments,
  openDispute,
  payOrder,
  reconcileMerchant,
  resolveDispute,
  resolvePayment,
  scanForRisk,
  setPaymentLinkEnabled,
  startPaymentLink,
  sweep,
  type Engine,
} from '../src/index.ts';

let db: Database;
let engine: Engine;
let shop: TenantScope;
let offset = 0;
const clock = () => new Date(Date.now() + offset);
const wait = (seconds: number) => void (offset += seconds * 1000);

beforeAll(async () => {
  db = createDatabase(await prepareTestDatabase('engine'));
  engine = { db, clock, providers: createProviders(db, { clock, timeoutMs: 0 }) };
});
afterAll(() => db?.$disconnect());

// Every test gets its own merchant, so ledger totals can be checked exactly.
beforeEach(async () => {
  offset = 0;
  const merchant = await db.merchant.create({ data: { id: newId('merchant'), name: 'Shop' } });
  shop = { merchantId: merchant.id, mode: 'TEST' };
});

const order = (amount = 49_900) =>
  createOrder(engine, shop, newId('order'), { amount, currency: 'INR', metadata: {} });
const paid = async (instrument = 'card_success', amount = 49_900) =>
  payOrder(engine, shop, (await order(amount)).id, instrument);
const refund = (paymentId: string, amount?: number) =>
  createRefund(engine, shop, newId('refund'), { paymentId, ...(amount && { amount }) });
const events = async () =>
  (await db.webhookEvent.findMany({ where: shop })).map((e) => e.type).sort();
const balance = async () => (await getMerchantBalances(engine, shop)).INR ?? 0n;
const outcomes = <T>(results: PromiseSettledResult<T>[]) => ({
  ok: results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
  codes: results.flatMap((r) => (r.status === 'rejected' ? [r.reason.code] : [])),
});

describe('paying an order', () => {
  it('captures the money once, with history, ledger and events', async () => {
    const payment = await paid();
    expect(payment).toMatchObject({ status: 'CAPTURED', capturedAmount: 49_900n });
    expect((await getOrder(engine, shop, payment.orderId)).status).toBe('PAID');
    const { statusChanges } = await getPayment(engine, shop, payment.id);
    expect(statusChanges.map((c) => c.toStatus)).toEqual(['PENDING', 'AUTHORISED', 'CAPTURED']);
    expect(await balance()).toBe(49_900n);
    expect(await events()).toEqual(['payment.authorised', 'payment.created', 'payment.succeeded']);
  });

  it.each([
    ['card_declined', 'card_declined'],
    ['card_insufficient_funds', 'insufficient_funds'],
    ['netbanking_failed', 'bank_rejected'],
  ])('%s fails, and the customer can try again', async (instrument, code) => {
    const { id } = await order();
    const failed = await payOrder(engine, shop, id, instrument);
    expect(failed).toMatchObject({ status: 'FAILED', failureCode: code, capturedAmount: 0n });
    expect(await balance()).toBe(0n);
    expect((await payOrder(engine, shop, id, 'upi_success')).status).toBe('CAPTURED');
    expect(await balance()).toBe(49_900n);
  });

  it('takes the money once when 25 payments arrive together, five times over', async () => {
    // Open all database connections first; otherwise the requests queue up politely.
    await Promise.all(Array.from({ length: 10 }, () => db.$queryRaw`SELECT pg_sleep(0.05)::text`));
    for (let round = 1; round <= 5; round++) {
      const { id } = await order();
      const { ok, codes } = outcomes(
        await Promise.allSettled(
          Array.from({ length: 25 }, () => payOrder(engine, shop, id, 'card_success')),
        ),
      );
      expect(ok).toHaveLength(1);
      expect(codes).toHaveLength(24);
      for (const code of codes) {
        expect(['PAYMENT_IN_PROGRESS', 'ORDER_NOT_PAYABLE']).toContain(code);
      }
      const payments = await db.payment.findMany({ where: { orderId: id } });
      const paymentId = { in: payments.map((p) => p.id) };
      expect(await db.sandboxCharge.count({ where: { paymentId } })).toBe(1);
      expect(await balance()).toBe(49_900n * BigInt(round));
    }
  });

  it("does not see another merchant's order", async () => {
    const { id } = await order();
    const other = await db.merchant.create({ data: { id: newId('merchant'), name: 'Other' } });
    const attempt = payOrder(engine, { ...shop, merchantId: other.id }, id, 'card_success');
    await expect(attempt).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses live mode and real providers', async () => {
    const live = { ...shop, mode: 'LIVE' as const };
    const input = { amount: 100, currency: 'INR' as const, metadata: {} };
    await expect(createOrder(engine, live, newId('order'), input)).rejects.toMatchObject({
      code: 'LIVE_MODE_DISABLED',
    });
    for (const id of ['RAZORPAY', 'CASHFREE', 'STRIPE'] as const) {
      await expect(engine.providers[id].lookup('x')).rejects.toThrow(/not available/);
    }
  });

  it('sends customers back only to registered sites', async () => {
    await db.merchant.update({
      where: { id: shop.merchantId },
      data: { returnOrigins: ['https://shop.example'] },
    });
    const { id: orderId } = await order();
    const open = (successUrl: string) =>
      createCheckoutSession(engine, shop, newId('checkoutSession'), newId('order'), {
        orderId,
        successUrl,
      });
    await expect(open('https://shop.example/thanks')).resolves.toBeTruthy();
    for (const url of [
      'https://shop.example.evil.test/',
      'https://shop.example@evil.test/',
      'http://shop.example/',
      'javascript:alert(1)',
    ]) {
      await expect(open(url)).rejects.toMatchObject({ code: 'RETURN_URL_NOT_ALLOWED' });
    }
  });
});

describe('slow, lost and cancelled payments', () => {
  it('settles a pending payment later', async () => {
    const payment = await paid('upi_pending');
    expect(payment.status).toBe('PENDING');
    expect((await resolvePayment(engine, shop, payment.id)).status).toBe('PENDING');
    wait(21);
    await sweep(engine);
    expect((await getPayment(engine, shop, payment.id)).status).toBe('CAPTURED');
    expect(await balance()).toBe(49_900n);
  });

  it('keeps a timed-out payment pending, then expires it', async () => {
    const payment = await paid('upi_timeout');
    expect(payment.status).toBe('PENDING');
    await expect(payOrder(engine, shop, payment.orderId, 'card_success')).rejects.toMatchObject({
      code: 'PAYMENT_IN_PROGRESS',
    });
    wait(16 * 60);
    await sweep(engine);
    expect((await getPayment(engine, shop, payment.id)).status).toBe('EXPIRED');
    expect(await events()).toContain('payment.expired');
    expect((await payOrder(engine, shop, payment.orderId, 'card_success')).status).toBe('CAPTURED');
  });

  it('records money that arrived even though the payment ran out of time', async () => {
    const payment = await paid('upi_pending');
    wait(16 * 60); // both past "succeeds after 20 seconds" and past expiry
    await sweep(engine);
    expect((await getPayment(engine, shop, payment.id)).status).toBe('CAPTURED');
  });

  it('recovers a payment whose server stopped after the provider took the money', async () => {
    const real = engine.providers.SANDBOX;
    const crashing: Engine = {
      ...engine,
      providers: {
        ...engine.providers,
        SANDBOX: {
          ...real,
          charge: async (request) => {
            await real.charge(request);
            throw new Error('server stopped');
          },
        },
      },
    };
    const { id } = await order();
    await expect(payOrder(crashing, shop, id, 'card_success')).rejects.toThrow('server stopped');
    expect(await balance()).toBe(0n);
    wait(11);
    await sweep(engine);
    expect(await balance()).toBe(49_900n);
    expect((await getOrder(engine, shop, id)).status).toBe('PAID');
  });

  it('cancels a pending payment, but never one that already succeeded', async () => {
    const pending = await paid('upi_pending');
    expect((await cancelPayment(engine, shop, pending.id)).status).toBe('CANCELLED');
    wait(60);
    await sweep(engine);
    expect((await getPayment(engine, shop, pending.id)).status).toBe('CANCELLED');

    const late = await paid('upi_pending');
    wait(60);
    expect((await cancelPayment(engine, shop, late.id)).status).toBe('CAPTURED');
  });

  it('refuses a charge that reaches the provider after it was cancelled', async () => {
    const request = { paymentId: newId('payment'), amount: 500n, currency: 'INR' };
    await engine.providers.SANDBOX.cancel(request);
    const late = await engine.providers.SANDBOX.charge({ ...request, instrument: 'card_success' });
    expect(late.status).toBe('cancelled');
  });

  it('ends in one state when success, expiry and cancellation race', async () => {
    const payment = await paid('upi_pending');
    wait(16 * 60);
    await Promise.all([
      ...Array.from({ length: 5 }, () => resolvePayment(engine, shop, payment.id)),
      ...Array.from({ length: 5 }, () => cancelPayment(engine, shop, payment.id)),
      sweep(engine),
      sweep(engine),
    ]);
    const { status, statusChanges } = await getPayment(engine, shop, payment.id);
    expect(status).toBe('CAPTURED');
    expect(statusChanges).toHaveLength(3);
    expect(await balance()).toBe(49_900n);
  });

  it('expires unpaid orders and sessions', async () => {
    const { id } = await order();
    const session = await createCheckoutSession(engine, shop, newId('checkoutSession'), 'hash-x', {
      orderId: id,
    });
    wait(25 * 3600);
    await sweep(engine);
    expect((await getOrder(engine, shop, id)).status).toBe('EXPIRED');
    const row = await db.checkoutSession.findUniqueOrThrow({ where: { id: session.id } });
    expect(row.status).toBe('EXPIRED');
    await expect(payOrder(engine, shop, id, 'card_success')).rejects.toMatchObject({
      code: 'ORDER_NOT_PAYABLE',
    });
  });
});

describe('refunds', () => {
  it('refunds in parts, then in full', async () => {
    const { id } = await paid();
    expect((await refund(id, 10_000)).status).toBe('SUCCEEDED');
    expect((await getPayment(engine, shop, id)).status).toBe('PARTIALLY_REFUNDED');
    expect((await refund(id, 900)).status).toBe('SUCCEEDED');
    expect((await refund(id)).amount).toBe(39_000n);
    expect((await getPayment(engine, shop, id)).status).toBe('REFUNDED');
    expect(await balance()).toBe(0n);
    await expect(refund(id)).rejects.toMatchObject({ code: 'PAYMENT_NOT_REFUNDABLE' });
  });

  it('refuses too much, and refuses unpaid payments', async () => {
    const { id } = await paid();
    await expect(refund(id, 49_901)).rejects.toMatchObject({ code: 'REFUND_EXCEEDS_BALANCE' });
    const failed = await paid('card_declined');
    await expect(refund(failed.id)).rejects.toMatchObject({ code: 'PAYMENT_NOT_REFUNDABLE' });
  });

  it('never refunds more than was paid when 20 refunds arrive together', async () => {
    const { id } = await paid('card_success', 10_000);
    const { ok, codes } = outcomes(
      await Promise.allSettled(Array.from({ length: 20 }, () => refund(id, 3_000))),
    );
    expect(ok).toHaveLength(3);
    expect(codes).toHaveLength(17);
    expect(new Set(codes)).toEqual(new Set(['REFUND_EXCEEDS_BALANCE']));
    expect(await balance()).toBe(1_000n);
    const payment = await getPayment(engine, shop, id);
    expect(payment).toMatchObject({ refundedAmount: 9_000n, refundPendingAmount: 0n });
  });

  it('gives the money back to the balance when a refund fails', async () => {
    const { id } = await paid('card_refund_fails');
    expect(await refund(id, 500)).toMatchObject({
      status: 'FAILED',
      failureCode: 'refund_rejected',
    });
    const payment = await getPayment(engine, shop, id);
    expect(payment).toMatchObject({ status: 'CAPTURED', refundPendingAmount: 0n });
    expect(await balance()).toBe(49_900n);
    expect(await events()).toContain('refund.failed');
  });

  it('finishes a refund whose server stopped half-way, without paying twice', async () => {
    const { id } = await paid();
    const real = engine.providers.SANDBOX;
    const crashing: Engine = {
      ...engine,
      providers: {
        ...engine.providers,
        SANDBOX: {
          ...real,
          refund: async (request) => {
            await real.refund(request);
            throw new Error('server stopped');
          },
        },
      },
    };
    await expect(
      createRefund(crashing, shop, newId('refund'), { paymentId: id, amount: 700 }),
    ).rejects.toThrow('server stopped');
    wait(11);
    await sweep(engine);
    expect((await getPayment(engine, shop, id)).refundedAmount).toBe(700n);
    const charge = await db.sandboxCharge.findUniqueOrThrow({ where: { paymentId: id } });
    expect(charge.refundedAmount).toBe(700n);
  });
});

describe('database rules', () => {
  it('has the same state diagram as the code', async () => {
    // Money totals that satisfy each status, so that only the transition is tested.
    const totals = (status: string) => ({
      capturedAmount: ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(status) ? 100n : 0n,
      refundedAmount: status === 'REFUNDED' ? 100n : status === 'PARTIALLY_REFUNDED' ? 50n : 0n,
    });
    for (const from of PAYMENT_STATUSES) {
      for (const to of PAYMENT_STATUSES) {
        if (from === to) continue;
        const { id } = await db.payment.create({
          data: {
            id: newId('payment'),
            ...shop,
            orderId: (await order(100)).id,
            amount: 100n,
            currency: 'INR',
            method: 'CARD',
            instrument: 'card_success',
            expiresAt: clock(),
            status: from,
            ...totals(from),
          },
        });
        const allowed = await db.payment
          .update({ where: { id }, data: { status: to, ...totals(to) } })
          .then(() => true)
          .catch((error: Error) => {
            expect(error.message).toMatch(/cannot go from/);
            return false;
          });
        expect(`${from} to ${to}: ${allowed}`).toBe(`${from} to ${to}: ${canTransition(from, to)}`);
      }
    }
  });

  it('fixes the price of an order and payment', async () => {
    const payment = await paid();
    await expect(
      db.order.update({ where: { id: payment.orderId }, data: { amount: 1n } }),
    ).rejects.toThrow(/cannot change/);
    await expect(
      db.payment.update({ where: { id: payment.id }, data: { amount: 1n } }),
    ).rejects.toThrow(/cannot change/);
  });
});

describe('reconciliation', () => {
  const reconcile = () => {
    wait(61);
    return reconcileMerchant(engine, shop);
  };

  it('is clean after a mix of payments and refunds', async () => {
    const first = await paid();
    await refund(first.id, 100);
    await paid('card_declined');
    await paid('netbanking_success');
    expect(await reconcile()).toMatchObject({ status: 'CLEAN', checked: 3, issues: 0 });
  });

  it('reports a difference once, and closes it when the records agree again', async () => {
    const { id: paymentId } = await paid();
    const setCharge = (status: 'FAILED' | 'SUCCEEDED') =>
      db.sandboxCharge.update({ where: { paymentId }, data: { status } });
    const issues = () => db.reconciliationIssue.findMany({ where: { paymentId } });

    await setCharge('FAILED');
    expect(await reconcile()).toMatchObject({ status: 'ISSUES_FOUND', issues: 1 });
    expect(await reconcile()).toMatchObject({ status: 'ISSUES_FOUND', issues: 1 });
    expect(await issues()).toMatchObject([
      {
        kind: 'PROVIDER_CAPTURE_MISMATCH',
        expectedAmount: 49_900n,
        actualAmount: 0n,
        resolvedAt: null,
      },
    ]);
    await setCharge('SUCCEEDED');
    expect((await reconcile()).status).toBe('CLEAN');
    expect((await issues())[0]!.resolvedAt).not.toBeNull();
  });
});

describe('listing', () => {
  it('pages through every payment once, even with equal timestamps', async () => {
    const createdAt = new Date();
    const same: Engine = { ...engine, clock: () => createdAt };
    for (let i = 0; i < 7; i++) {
      const { id } = await order();
      await payOrder(same, shop, id, 'card_success');
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listPayments(engine, shop, { limit: 3, cursor });
      seen.push(...page.items.map((p) => p.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(new Set(seen).size).toBe(7);
    expect(seen).toHaveLength(7);
  });
});

describe('payment links', () => {
  type Extra = { maxPayments?: number; expiresAt?: string };
  const link = (extra: Extra = {}) =>
    createPaymentLink(engine, shop, newId('paymentLink'), {
      title: 'Pottery class',
      amount: 75_000,
      currency: 'INR',
      ...extra,
    });
  const visitor = (email = 'diya@example.test', name = 'Diya') => ({ email, name });
  const start = async (slug: string, email?: string) =>
    (await startPaymentLink(engine, slug, visitor(email))).order;

  it('makes a new order for each visitor, priced by the link', async () => {
    const { id, slug } = await link();
    const first = await start(slug);
    const second = await start(slug, 'kabir@example.test');
    expect(first).toMatchObject({
      amount: 75_000n,
      paymentLinkId: id,
      description: 'Pottery class',
    });
    expect(second.id).not.toBe(first.id);
    await payOrder(engine, shop, first.id, 'card_success');
    expect(await getPaymentLink(engine, shop, id)).toMatchObject({
      paymentsCount: 1,
      status: 'ACTIVE',
    });
  });

  it('never takes more payments than its limit, even at the same moment', async () => {
    const { id, slug } = await link({ maxPayments: 3 });
    const orders = [];
    for (let i = 0; i < 10; i++) orders.push(await start(slug, `visitor${i}@example.test`));
    const { ok, codes } = outcomes(
      await Promise.allSettled(orders.map((o) => payOrder(engine, shop, o.id, 'card_success'))),
    );
    expect(ok).toHaveLength(3);
    expect(codes).toEqual(Array(7).fill('PAYMENT_LINK_CLOSED'));
    expect(await getPaymentLink(engine, shop, id)).toMatchObject({
      paymentsCount: 3,
      status: 'COMPLETED',
    });
    await expect(start(slug)).rejects.toMatchObject({ code: 'PAYMENT_LINK_CLOSED' });
  });

  it('holds a place while a payment is pending, and frees it if that fails', async () => {
    const { slug } = await link({ maxPayments: 1 });
    const [first, second] = [await start(slug), await start(slug, 'kabir@example.test')];
    const slow = await payOrder(engine, shop, first.id, 'upi_timeout');
    await expect(payOrder(engine, shop, second.id, 'card_success')).rejects.toMatchObject({
      code: 'PAYMENT_LINK_CLOSED',
    });
    await cancelPayment(engine, shop, slow.id);
    expect((await payOrder(engine, shop, second.id, 'card_success')).status).toBe('CAPTURED');
  });

  it('closes when it expires or is switched off, even for open checkouts', async () => {
    const soon = await link({ expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const order1 = await start(soon.slug);
    wait(61);
    expect((await getPublicPaymentLink(engine, soon.slug)).status).toBe('EXPIRED');
    await expect(payOrder(engine, shop, order1.id, 'card_success')).rejects.toMatchObject({
      code: 'PAYMENT_LINK_CLOSED',
    });
    await expect(link({ expiresAt: '2020-01-01T00:00:00Z' })).rejects.toThrow('in the future');

    const { id, slug } = await link();
    const order2 = await start(slug);
    await setPaymentLinkEnabled(engine, shop, id, false);
    await expect(payOrder(engine, shop, order2.id, 'card_success')).rejects.toMatchObject({
      code: 'PAYMENT_LINK_CLOSED',
    });
    await setPaymentLinkEnabled(engine, shop, id, true);
    expect((await payOrder(engine, shop, order2.id, 'card_success')).status).toBe('CAPTURED');
  });

  it("does not let a visitor rename the merchant's existing customer", async () => {
    await createOrder(engine, shop, newId('order'), {
      amount: 100,
      currency: 'INR',
      metadata: {},
      customer: { email: 'diya@example.test', name: 'Diya Sen' },
    });
    const { slug } = await link();
    await startPaymentLink(engine, slug, visitor('diya@example.test', 'Impostor'));
    const customers = await db.customer.findMany({ where: shop });
    expect(customers.map((c) => c.name)).toEqual(['Diya Sen']);
  });
});

describe('disputes', () => {
  const dispute = (paymentId: string, amount?: number) =>
    openDispute(engine, shop, paymentId, { reason: 'NOT_RECEIVED', amount });

  it('holds the money until it is decided, and gives it back when won', async () => {
    const payment = await paid();
    const { id } = await dispute(payment.id, 40_000);
    await expect(refund(payment.id, 10_000)).rejects.toMatchObject({
      code: 'REFUND_EXCEEDS_BALANCE',
    });
    await refund(payment.id, 9_900);
    await expect(refund(payment.id)).rejects.toMatchObject({ code: 'PAYMENT_NOT_REFUNDABLE' });
    expect(await balance()).toBe(40_000n);
    await resolveDispute(engine, id, 'WON');
    expect(await balance()).toBe(40_000n);
    expect((await refund(payment.id)).amount).toBe(40_000n);
  });

  it('takes the money out of the balance once when lost, and the books still agree', async () => {
    const payment = await paid();
    const { id } = await dispute(payment.id);
    const { ok, codes } = outcomes(
      await Promise.allSettled([1, 2, 3].map(() => resolveDispute(engine, id, 'LOST'))),
    );
    expect(ok).toHaveLength(1);
    expect(codes).toEqual(['ALREADY_DECIDED', 'ALREADY_DECIDED']);
    expect(await balance()).toBe(0n);
    await expect(refund(payment.id)).rejects.toMatchObject({ code: 'PAYMENT_NOT_REFUNDABLE' });
    await expect(dispute(payment.id)).rejects.toMatchObject({ code: 'NOT_DISPUTABLE' });
    wait(120);
    expect(await reconcileMerchant(engine, shop)).toMatchObject({ status: 'CLEAN', checked: 1 });
  });

  it('never gives money back twice when a refund and a dispute race', async () => {
    for (let round = 0; round < 5; round++) {
      const payment = await paid();
      const { ok } = outcomes(
        await Promise.allSettled<unknown>([refund(payment.id), dispute(payment.id)]),
      );
      expect(ok).toHaveLength(1);
    }
  });

  it('refuses payments without money, and amounts that are too large', async () => {
    const failed = await paid('card_declined');
    await expect(dispute(failed.id)).rejects.toMatchObject({ code: 'NOT_DISPUTABLE' });
    const payment = await paid();
    await expect(dispute(payment.id, 49_901)).rejects.toMatchObject({ code: 'NOT_DISPUTABLE' });
  });

  it('notices a lost dispute that is missing from the ledger', async () => {
    const payment = await paid();
    const { id } = await dispute(payment.id);
    await db.dispute.update({ where: { id }, data: { status: 'LOST', resolvedAt: new Date() } });
    wait(120);
    expect(await reconcileMerchant(engine, shop)).toMatchObject({ issues: 1 });
    const [issue] = await db.reconciliationIssue.findMany({ where: shop });
    expect(issue!.kind).toBe('LEDGER_DISPUTE_MISMATCH');
  });
});

describe('clean-up', () => {
  it('forgets webhook history after 90 days, but nothing that is still waiting', async () => {
    await paid();
    const old = await db.webhookEvent.findMany({ where: shop });
    const url = 'https://a.example';
    const endpointId = newId('webhookEndpoint');
    await db.webhookEndpoint.create({
      data: { id: endpointId, ...shop, url, encryptedSecret: 'x', events: [] },
    });
    const [finished, waiting, unsent] = old;
    await db.webhookEvent.updateMany({
      where: { id: { in: [finished!.id, waiting!.id] } },
      data: { dispatchedAt: new Date() },
    });
    const delivery = (eventId: string) => ({
      id: newId('webhookDelivery'),
      ...shop,
      eventId,
      endpointId,
      attemptNumber: 1,
      scheduledFor: new Date(),
    });
    await db.webhookDelivery.createMany({
      data: [
        { ...delivery(finished!.id), status: 'DEAD', finishedAt: new Date() },
        delivery(waiting!.id),
      ],
    });
    wait(89 * 86_400);
    await cleanUp(engine);
    expect(await db.webhookEvent.count({ where: shop })).toBe(3);
    wait(2 * 86_400);
    await cleanUp(engine);
    const left = await db.webhookEvent.findMany({ where: shop });
    expect(left.map(({ id }) => id).sort()).toEqual([waiting!.id, unsent!.id].sort());
  });
});

describe('risk rules', () => {
  const flags = async () => {
    await Promise.all([1, 2].map(() => scanForRisk(engine, new Date(Date.now() - 86_400_000))));
    const rows = await db.riskFlag.findMany({ where: shop });
    return rows.map((flag) => [flag.rule, flag.paymentId]);
  };
  async function buy(amount: number, instrument: string, email = 'a@example.test') {
    wait(60);
    const { id } = await createOrder(engine, shop, newId('order'), {
      amount,
      currency: 'INR',
      metadata: {},
      customer: { email },
    });
    return payOrder(engine, shop, id, instrument);
  }

  it('flags one customer failing again and again, once', async () => {
    const failed = [];
    for (let i = 0; i < 4; i++) failed.push(await buy(100, 'card_declined'));
    for (let i = 0; i < 4; i++) await buy(100, 'card_declined', `other${i}@example.test`);
    expect(await flags()).toEqual([]);
    for (let i = 0; i < 3; i++) failed.push(await buy(100, 'card_declined'));
    expect(await flags()).toEqual([['MANY_FAILURES', failed[4]!.id]]);
  });

  it('flags a payment far above the usual, once there is a usual', async () => {
    await buy(100_000, 'card_success'); // the first payments cannot be compared
    for (let i = 0; i < 20; i++) await buy(1_000, 'card_success');
    expect(await flags()).toEqual([]);
    const large = await buy(60_000, 'card_success');
    expect(await flags()).toEqual([['LARGE_PAYMENT', large.id]]);
  });

  it('flags a day with many refunds', async () => {
    const refunded = [];
    for (let i = 0; i < 6; i++) {
      const payment = await buy(1_000, 'card_success');
      wait(1);
      await refund(payment.id);
      refunded.push(payment.id);
    }
    expect(await flags()).toEqual([['MANY_REFUNDS', refunded[4]]]);
  });
});
