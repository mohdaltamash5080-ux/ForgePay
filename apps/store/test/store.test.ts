import { ForgePay, type ForgePayEvent, type Payment } from '@forgepay/sdk';
import { prepareTestDatabase } from '@forgepay/db/testing';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { demoSecrets as forgepaySide } from '../../../packages/seed/src/demo-secrets.ts';
import { demoSecrets } from '../src/lib/demo-secrets.ts';
import { createDatabase, type StoreDatabase } from '../src/lib/database.ts';
import { basketInput, createStore } from '../src/lib/store.ts';

let db: StoreDatabase;
beforeAll(async () => {
  db = createDatabase(await prepareTestDatabase('store'));
});
afterAll(() => db?.close());

// A stand-in for the ForgePay API that the real SDK talks to.
let requests: { method: string; path: string; key: string | null; body: Record<string, unknown> }[];
let payments: Payment[];
const answer = (data: unknown, extra = {}) => Response.json({ data, ...extra });
const forgepay = new ForgePay(`fp_test_sk_${'a'.repeat(40)}`, {
  fetch: async (input, init = {}) => {
    const url = new URL(String(input));
    const path = url.pathname.replace('/api/v1', '');
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const key = new Headers(init.headers).get('Idempotency-Key');
    requests.push({ method: init.method ?? 'GET', path, key, body });
    if (path === '/orders') return answer({ id: `ord_${body.receipt}` });
    if (path === '/checkout/sessions') return answer({ url: `https://pay.example/#${key}` });
    if (path === '/payments') {
      const found = payments.filter((p) => p.orderId === url.searchParams.get('orderId'));
      return answer(found, { nextCursor: null });
    }
    return answer(payments.find((p) => p.id === path.split('/').at(-1)));
  },
});
const store = () => createStore(db, forgepay, 'https://shop.example');

beforeEach(() => {
  requests = [];
  payments = [];
});

let counter = 0;
const basket = (extra: object = {}) =>
  basketInput.parse({
    cartKey: crypto.randomUUID(),
    items: [
      { id: 'masala-chai', quantity: 2 },
      { id: 'clay-cups', quantity: 1 },
    ],
    name: 'Diya',
    email: 'diya@example.test',
    ...extra,
  });
const TOTAL = 2 * 34_900 + 44_900;

function payment(purchaseId: string, changes: Partial<Payment> = {}): Payment {
  const made: Payment = {
    id: `pay_${++counter}`,
    object: 'payment',
    mode: 'TEST',
    orderId: `ord_${purchaseId}`,
    amount: TOTAL,
    currency: 'INR',
    status: 'CAPTURED',
    method: 'CARD',
    capturedAmount: TOTAL,
    refundedAmount: 0,
    refundableAmount: TOTAL,
    failure: null,
    createdAt: new Date().toISOString(),
    ...changes,
  };
  payments.push(made);
  return made;
}
const event = (type: string, data: object) =>
  ({
    id: `evt_${++counter}`,
    object: 'event',
    type,
    mode: 'TEST',
    createdAt: '',
    data,
  }) as ForgePayEvent;
const packed = (view: { diary: { what: string }[] }) =>
  view.diary.filter(({ what }) => what.includes('packed parcel'));

it('works the price out itself and refuses one from the browser', async () => {
  const { id } = await store().checkOut(basket());
  expect(requests[0]!.body).toMatchObject({ amount: TOTAL, currency: 'INR', receipt: id });
  expect(requests[1]!.body).toMatchObject({ successUrl: `https://shop.example/orders/${id}` });
  expect(() => basket({ amount: 1 })).toThrow();
  expect(() => basket({ items: [{ id: 'masala-chai', quantity: 1, price: 1 }] })).toThrow();
  expect(() => basket({ items: [{ id: 'masala-chai', quantity: -1 }] })).toThrow();
  expect(() => basket({ items: [] })).toThrow();
  const twice = { id: 'clay-cups', quantity: 10 };
  expect(() => basket({ items: [twice, twice] })).toThrow();
});

it('makes one purchase from one basket, however often Pay is pressed', async () => {
  const input = basket();
  const results = await Promise.all([1, 2, 3].map(() => store().checkOut(input)));
  expect(new Set(results.map((r) => r.id)).size).toBe(1);
  expect(new Set(results.map((r) => r.url)).size).toBe(1);
  const orders = requests.filter((r) => r.path === '/orders');
  expect(new Set(orders.map((r) => r.key)).size).toBe(1);
});

it('packs one parcel when messages repeat and the customer looks at the same time', async () => {
  const { id } = await store().checkOut(basket());
  const paid = event('payment.succeeded', payment(id));
  const another = { ...paid, id: 'evt_other' };
  const results = await Promise.all([
    store().receive(paid),
    store().receive(paid),
    store().receive(another as ForgePayEvent),
    store().look(id),
    store().look(id),
  ]);
  expect(results.filter((result) => result === 'repeat')).toHaveLength(1);
  const view = (await store().look(id))!;
  expect(view.status).toBe('PAID');
  expect(view.parcel).toMatch(/^CK-/);
  expect(packed(view)).toHaveLength(1);
});

it('asks ForgePay itself if no message has come, and believes nobody else', async () => {
  const { id } = await store().checkOut(basket());
  payment(id, { status: 'FAILED', capturedAmount: 0 });
  expect((await store().look(id))!.status).toBe('WAITING');
  payment(id);
  // Asked a moment ago, so it waits before asking again.
  expect((await store().look(id))!.status).toBe('WAITING');
  await db.transaction((tx) =>
    tx.query("UPDATE demo_store.purchases SET asked_at = now() - interval '1 minute'"),
  );
  expect((await store().look(id))!.status).toBe('PAID');
  await expect(store().payAgain(id)).rejects.toThrow('already paid');
});

it('does not pack when the amount or currency is wrong', async () => {
  for (const wrong of [{ capturedAmount: 100 }, { currency: 'USD' }]) {
    const { id } = await store().checkOut(basket());
    await store().receive(event('payment.succeeded', payment(id, wrong)));
    const view = (await store().look(id))!;
    expect(view.status).toBe('WAITING');
    expect(view.parcel).toBeNull();
  }
});

it('follows refunds, even when the refund message arrives first', async () => {
  const { id } = await store().checkOut(basket());
  const paid = payment(id, { refundedAmount: 5_000 });
  await store().receive(event('refund.succeeded', { paymentId: paid.id, amount: 5_000 }));
  await store().receive(event('payment.succeeded', { ...paid, refundedAmount: 0 }));
  expect(await store().look(id)).toMatchObject({ status: 'PAID', refunded: 5_000 });
  paid.refundedAmount = TOTAL;
  await store().receive(event('refund.succeeded', { paymentId: paid.id, amount: TOTAL - 5_000 }));
  const view = (await store().look(id))!;
  expect(view).toMatchObject({ status: 'REFUNDED', refunded: TOTAL });
  expect(packed(view)).toHaveLength(1);
});

it('forgets a message it could not finish, so that it can be sent again', async () => {
  const { id } = await store().checkOut(basket());
  // The database refuses a zero byte, half-way through the work.
  const broken = event('payment.succeeded', { ...payment(id), id: 'pay_\0' });
  await expect(store().receive(broken)).rejects.toThrow();
  const repaired = { ...broken, data: payment(id) } as ForgePayEvent;
  expect(await store().receive(repaired)).toBe('done');
  expect((await store().look(id))!.status).toBe('PAID');
});

it("ignores payments that are not this shop's, and unknown orders", async () => {
  expect(await store().receive(event('payment.succeeded', payment('someone-else')))).toBe('done');
  expect(await store().receive(event('webhook.test', { message: 'hi' }))).toBe('done');
  expect(await store().look('missing')).toBeNull();
  await expect(store().payAgain('missing')).rejects.toThrow('no such order');
});

it('makes the same keys as ForgePay from the shared secret', () => {
  expect(demoSecrets('one shared secret')).toEqual(forgepaySide('one shared secret'));
  expect(demoSecrets('one shared secret').apiKey).toMatch(/^fp_test_sk_[a-f0-9]{40}$/);
  expect(demoSecrets('another')).not.toEqual(demoSecrets('one shared secret'));
});

it('forgets old purchases, and stops a script from filling the database', async () => {
  const { id: old } = await store().checkOut(basket());
  const run = (text: string, values: unknown[] = []) =>
    db.transaction((tx) => tx.query(text, values));
  await run(
    `UPDATE demo_store.purchases SET created_at = now() - interval '31 days' WHERE id = $1`,
    [old],
  );
  const { id: fresh } = await store().checkOut(basket());
  expect(await store().look(old)).toBeNull();
  expect(await store().look(fresh)).not.toBeNull();

  await run(`INSERT INTO demo_store.purchases (id, cart_key, lines, amount, name, email)
    SELECT 'fill-' || n, 'fill-' || n, '[]', 1, 'x', 'x' FROM generate_series(1, 100) n`);
  await expect(store().checkOut(basket())).rejects.toThrow(/very busy/);
});
