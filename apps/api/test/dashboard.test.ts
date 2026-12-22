import {
  createOrder,
  createRefund,
  payOrder,
  type Engine,
  type TenantScope,
} from '@forgepay/engine';
import { createProviders } from '@forgepay/providers';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { csvRow } from '../src/lib/csv.ts';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
type Owner = Awaited<ReturnType<TestApp['createOwner']>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

const base = (owner: Owner) => `/api/internal/merchants/${owner.merchantId}`;
const get = (owner: Owner, path: string) => owner.agent.get(`${base(owner)}${path}`);
const send = (owner: Owner, method: 'post' | 'patch', path: string, body: object, key = 'k') =>
  owner.agent[method](`${base(owner)}${path}`)
    .set({ 'X-CSRF-Token': owner.csrf(), 'Idempotency-Key': key })
    .send(body);

type Sale = {
  at?: string;
  amount?: number;
  currency?: 'INR' | 'USD';
  instrument?: string;
  refund?: number;
  name?: string;
  description?: string;
};

/** Makes a payment through the real engine, at a chosen moment. */
async function sell(owner: Owner, sale: Sale = {}) {
  const { amount = 10_000, currency = 'INR', instrument = 'card_success', name = 'Meera' } = sale;
  const clock = () => (sale.at ? new Date(sale.at) : new Date());
  const engine: Engine = {
    db: t.db,
    clock,
    providers: createProviders(t.db, { clock, timeoutMs: 0 }),
  };
  const scope: TenantScope = { merchantId: owner.merchantId, mode: 'TEST' };
  const order = await createOrder(engine, scope, t.newId('order'), {
    amount,
    currency,
    metadata: {},
    description: sale.description,
    customer: { name, email: `${name.toLowerCase().replace(/\W/g, '')}@example.test` },
  });
  const payment = await payOrder(engine, scope, order.id, instrument);
  if (sale.refund) {
    await createRefund(engine, scope, t.newId('refund'), {
      paymentId: payment.id,
      amount: sale.refund,
    });
  }
  return payment;
}

describe('overview', () => {
  it('adds up exactly what is in the database', async () => {
    const owner = await t.createOwner();
    await sell(owner, { at: '2026-03-01T06:00:00Z', amount: 10_000, refund: 2_500 });
    await sell(owner, { at: '2026-03-03T06:00:00Z', amount: 5_000, instrument: 'upi_success' });
    await sell(owner, { at: '2026-03-03T07:00:00Z', instrument: 'card_declined' });
    await sell(owner, { at: '2026-03-03T08:00:00Z', instrument: 'upi_pending' });
    await sell(owner, { at: '2026-03-03T09:00:00Z', amount: 7_700, currency: 'USD' });
    await sell(owner, { at: '2026-02-28T06:00:00Z', amount: 99_900 }); // outside the range

    const res = await get(owner, '/overview?from=2026-03-01&to=2026-03-04').expect(200);
    expect(res.body.data).toEqual({
      currency: 'INR',
      currencies: ['INR', 'USD'],
      volume: 15_000,
      successful: 2,
      failed: 1,
      pending: 1,
      refunded: 2_500,
      successRate: 2 / 3,
      days: [
        { date: '2026-03-01', volume: 10_000, successful: 1, refunded: 2_500 },
        { date: '2026-03-02', volume: 0, successful: 0, refunded: 0 },
        { date: '2026-03-03', volume: 5_000, successful: 1, refunded: 0 },
        { date: '2026-03-04', volume: 0, successful: 0, refunded: 0 },
      ],
      methods: [
        { method: 'CARD', volume: 10_000, successful: 1 },
        { method: 'UPI', volume: 5_000, successful: 1 },
      ],
    });
    const usd = await get(owner, '/overview?from=2026-03-01&to=2026-03-04&currency=USD');
    expect(usd.body.data.volume).toBe(7_700);
  });

  it("uses the viewer's own midnight", async () => {
    const owner = await t.createOwner();
    // 20:00 UTC on 10 March is already 01:30 on 11 March in India.
    await sell(owner, { at: '2026-03-10T20:00:00Z' });
    const volume = async (zone: string) => {
      const res = await get(owner, `/overview?from=2026-03-11&to=2026-03-11&timeZone=${zone}`);
      expect(res.body.data.days).toHaveLength(1);
      expect(res.body.data.days[0].volume).toBe(res.body.data.volume);
      return res.body.data.volume;
    };
    expect(await volume('Asia/Calcutta')).toBe(10_000);
    expect(await volume('UTC')).toBe(0);
  });

  it('has no success rate without payments, and checks the dates', async () => {
    const owner = await t.createOwner();
    const empty = await get(owner, '/overview?from=2026-01-01&to=2026-01-02');
    expect(empty.body.data).toMatchObject({ volume: 0, successRate: null, methods: [] });
    for (const query of [
      'from=2026-01-05&to=2026-01-01',
      'from=2020-01-01&to=2026-01-01',
      'from=2026-01-01&to=2026-01-02&timeZone=Mars/Base',
      'from=nonsense&to=2026-01-01',
    ]) {
      await get(owner, `/overview?${query}`).expect(400);
    }
  });
});

describe('transactions', () => {
  it('filters, searches and pages', async () => {
    const owner = await t.createOwner();
    const first = await sell(owner, { name: 'Asha', description: 'Brass kettle' });
    await sell(owner, { name: 'Bilal', instrument: 'card_declined' });
    await sell(owner, { name: 'Chitra', instrument: 'upi_success' });
    const names = async (query: string) => {
      const res = await get(owner, `/payments?${query}`).expect(200);
      return res.body.data.items.map((p: { customer: { name: string } }) => p.customer.name);
    };
    expect(await names('')).toEqual(['Chitra', 'Bilal', 'Asha']);
    expect(await names('status=FAILED')).toEqual(['Bilal']);
    expect(await names('method=UPI')).toEqual(['Chitra']);
    expect(await names('q=ASHA')).toEqual(['Asha']);
    expect(await names('q=kettle')).toEqual(['Asha']);
    expect(await names(`q=${first.id}`)).toEqual(['Asha']);
    expect(await names('q=%25')).toEqual([]);
    const page = await get(owner, '/payments?limit=2');
    const next = await names(`limit=2&cursor=${page.body.data.nextCursor}`);
    expect(next).toEqual(['Asha']);
  });

  it('shows the full story of one payment', async () => {
    const owner = await t.createOwner();
    const { id } = await sell(owner, { refund: 4_000 });
    const { body } = await get(owner, `/payments/${id}`).expect(200);
    expect(body.data).toMatchObject({ refundableAmount: 6_000, customer: { name: 'Meera' } });
    expect(body.data.history).toHaveLength(4);
    expect(body.data.ledger.map((entry: { kind: string }) => entry.kind)).toEqual([
      'CAPTURE',
      'REFUND',
    ]);
  });

  it('exports the same rows as a spreadsheet, without live formulas', async () => {
    const owner = await t.createOwner();
    await sell(owner, { name: '=HYPERLINK("http://evil.test")', amount: 123_456 });
    await sell(owner, { instrument: 'card_declined' });
    const res = await get(owner, '/payments.csv?status=CAPTURED').expect(200);
    expect(res.headers['content-disposition']).toContain('forgepay-transactions.csv');
    const lines = res.text.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('1234.56');
    expect(lines[1]).toContain(`"'=HYPERLINK(""http://evil.test"")"`);
    expect(csvRow(['a,b', null, -5])).toBe('"a,b",,-5\r\n');
  });

  it('refunds from the dashboard once per click, and records who did it', async () => {
    const owner = await t.createOwner();
    const { id } = await sell(owner);
    const refund = (amount: number, key: string) =>
      send(owner, 'post', `/payments/${id}/refunds`, { amount }, key);
    const [a, b] = await Promise.all([refund(1_000, 'click'), refund(1_000, 'click')]);
    expect([a.status, b.status]).toContain(201);
    expect((await get(owner, `/payments/${id}`)).body.data.refundedAmount).toBe(1_000);
    expect((await refund(9_001, 'big')).body.error.code).toBe('REFUND_EXCEEDS_BALANCE');
    const log = await t.db.auditLog.findFirst({
      where: { merchantId: owner.merchantId, action: 'refund.requested' },
    });
    expect(log).toMatchObject({ actorId: owner.userId, metadata: { amount: 1_000 } });
    const list = await get(owner, '/refunds?status=SUCCEEDED').expect(200);
    expect(list.body.data.items).toMatchObject([{ paymentId: id, customer: { name: 'Meera' } }]);
  });
});

describe('customers and settings', () => {
  it('lists customers with what they paid after refunds', async () => {
    const owner = await t.createOwner();
    await sell(owner, { name: 'Dev', amount: 5_000, refund: 1_000 });
    await sell(owner, { name: 'Dev', amount: 2_000 });
    await sell(owner, { name: 'Esha', instrument: 'card_declined' });
    const res = await get(owner, '/customers').expect(200);
    expect(res.body.data.items).toMatchObject([
      { name: 'Esha', payments: 0, paid: [] },
      { name: 'Dev', payments: 2, paid: [{ currency: 'INR', amount: 6_000 }] },
    ]);
  });

  it('saves branding and return addresses, and refuses unsafe ones', async () => {
    const owner = await t.createOwner();
    const save = (body: object) => send(owner, 'patch', '', body);
    const saved = await save({
      brandColor: '#0A7F5A',
      returnOrigins: ['https://Shop.example/', 'http://localhost:3001', 'https://shop.example'],
    }).expect(200);
    expect(saved.body.data).toMatchObject({
      brandColor: '#0a7f5a',
      returnOrigins: ['https://shop.example', 'http://localhost:3001'],
    });
    for (const bad of [
      'http://shop.example',
      'https://shop.example/path',
      'javascript:alert(1)',
      'https://user@shop.example',
      'shop.example',
    ]) {
      await save({ returnOrigins: [bad] }).expect(400);
    }
    await save({ brandColor: 'red;}' }).expect(400);
  });

  it('opens a test checkout that works', async () => {
    const owner = await t.createOwner('Kettle House');
    const made = await send(owner, 'post', '/test-checkouts', { amount: 25_000 }).expect(201);
    const Authorization = `Checkout ${new URL(made.body.data.url).hash.slice(1)}`;
    const view = await supertest(t.app).get('/api/checkout/session').set({ Authorization });
    expect(view.body.data).toMatchObject({
      merchantName: 'Kettle House',
      order: { amount: 25_000 },
      customer: { email: owner.email },
    });
    const paid = await supertest(t.app)
      .post('/api/checkout/pay')
      .set({ Authorization })
      .send({ instrument: 'card_success' });
    expect(paid.body.data.payment.paidAt).toEqual(expect.any(String));
  });

  it('is closed to people outside the merchant', async () => {
    const owner = await t.createOwner();
    const stranger = await t.createOwner();
    const { id } = await sell(owner);
    for (const path of [
      '/overview?from=2026-01-01&to=2026-01-02',
      '/payments',
      '/payments.csv',
      `/payments/${id}`,
      '/refunds',
      '/customers',
    ]) {
      await get(owner, path).expect(200);
      await stranger.agent.get(`${base(owner)}${path}`).expect(404);
      await supertest(t.app)
        .get(`${base(owner)}${path}`)
        .expect(401);
    }
    // Asking through their own merchant does not work either.
    await get(stranger, `/payments/${id}`).expect(404);
    await send(stranger, 'post', `/payments/${id}/refunds`, {}).expect(404);
  });
});
