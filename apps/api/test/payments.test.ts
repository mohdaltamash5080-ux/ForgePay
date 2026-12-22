import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
type Client = Awaited<ReturnType<TestApp['createApiClient']>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

const ORDER = { amount: 49_900, currency: 'INR' };

async function openCheckout(client: Client, order: object = ORDER) {
  const created = await client.post('/orders', order).expect(201);
  const orderId: string = created.body.data.id;
  const session = await client.post('/checkout/sessions', { orderId }).expect(201);
  const token = new URL(session.body.data.url).hash.slice(1);
  const Authorization = `Checkout ${token}`;
  return {
    orderId,
    token,
    sessionId: session.body.data.id as string,
    view: () => supertest(t.app).get('/api/checkout/session').set({ Authorization }),
    pay: (body: object = { instrument: 'card_success' }) =>
      supertest(t.app).post('/api/checkout/pay').set({ Authorization }).send(body),
    cancel: () => supertest(t.app).post('/api/checkout/cancel').set({ Authorization }),
  };
}

describe('the whole payment journey', () => {
  it('goes from order to payment to refund', async () => {
    const client = await t.createApiClient();
    const checkout = await openCheckout(client, {
      ...ORDER,
      receipt: 'R-1',
      customer: { email: 'Meera@Example.test', name: 'Meera' },
      metadata: { cart: '7' },
    });
    const view = await checkout.view().expect(200);
    expect(view.body.data).toMatchObject({
      sandbox: true,
      status: 'OPEN',
      order: ORDER,
      payment: null,
    });

    const paid = await checkout.pay().expect(200);
    expect(paid.body.data).toMatchObject({ status: 'COMPLETED', payment: { status: 'CAPTURED' } });
    const order = await client.get(`/orders/${checkout.orderId}`).expect(200);
    expect(order.body.data).toMatchObject({ status: 'PAID', receipt: 'R-1' });

    const paymentId = paid.body.data.payment.id;
    const refund = await client.post('/refunds', { paymentId, amount: 9_900 }).expect(201);
    expect(refund.body.data).toMatchObject({ status: 'SUCCEEDED', amount: 9_900 });
    await client.get(`/refunds/${refund.body.data.id}`).expect(200);

    const payment = await client.get(`/payments/${paymentId}`).expect(200);
    expect(payment.body.data).toMatchObject({
      status: 'PARTIALLY_REFUNDED',
      refundedAmount: 9_900,
      refundableAmount: 40_000,
    });
    expect(payment.body.data.history.map((h: { to: string }) => h.to)).toEqual([
      'PENDING',
      'AUTHORISED',
      'CAPTURED',
      'PARTIALLY_REFUNDED',
    ]);
    const list = await client.get(`/payments?status=PARTIALLY_REFUNDED`).expect(200);
    expect(list.body.data).toHaveLength(1);
  });

  it('ignores nothing: an amount or status sent by the browser is refused', async () => {
    const checkout = await openCheckout(await t.createApiClient());
    for (const extra of [{ amount: 1 }, { status: 'CAPTURED' }]) {
      const res = await checkout.pay({ instrument: 'card_success', ...extra });
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
    await checkout.pay({ instrument: '4242424242424242' }).expect(400);
  });

  it('charges once for a double click, and lets a declined customer retry', async () => {
    const client = await t.createApiClient();
    const double = await openCheckout(client);
    const clicks = await Promise.all([double.pay(), double.pay(), double.pay()]);
    expect(clicks.filter((r) => r.status === 200)).toHaveLength(1);
    const list = await client.get(`/payments?orderId=${double.orderId}`);
    expect(list.body.data).toHaveLength(1);

    const retry = await openCheckout(client);
    const declined = await retry.pay({ instrument: 'card_declined' }).expect(200);
    expect(declined.body.data).toMatchObject({
      status: 'OPEN',
      payment: { status: 'FAILED', failure: { code: 'card_declined' } },
    });
    expect((await retry.pay()).body.data.payment.status).toBe('CAPTURED');
  });

  it('sets a timer for a pending payment and lets the customer cancel it', async () => {
    const checkout = await openCheckout(await t.createApiClient());
    const pending = await checkout.pay({ instrument: 'upi_pending' }).expect(200);
    const { id, status } = pending.body.data.payment;
    expect(status).toBe('PENDING');
    expect(t.expiries.some((job) => job.paymentId === id)).toBe(true);
    expect((await checkout.cancel()).body.data.payment.status).toBe('CANCELLED');
  });

  it('closes the checkout after it expires', async () => {
    const checkout = await openCheckout(await t.createApiClient());
    await t.db.checkoutSession.update({
      where: { id: checkout.sessionId },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    expect((await checkout.view()).body.data.status).toBe('EXPIRED');
    await checkout.pay().expect(410);
  });
});

describe('idempotency keys', () => {
  it('is required on every request that creates something', async () => {
    const client = await t.createApiClient();
    const res = await client.post('/orders', ORDER, '');
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('returns the first answer again, also when the JSON is in another order', async () => {
    const client = await t.createApiClient();
    const first = await client.post('/orders', ORDER, 'key-1').expect(201);
    const again = await client.post('/orders', { currency: 'INR', amount: 49_900 }, 'key-1');
    expect(again.status).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(await t.db.order.count({ where: { merchantId: client.merchantId } })).toBe(1);
  });

  it('refuses the same key for a different request, but not for another merchant', async () => {
    const client = await t.createApiClient();
    await client.post('/orders', ORDER, 'key-2').expect(201);
    const changed = await client.post('/orders', { ...ORDER, amount: 1 }, 'key-2');
    expect(changed.status).toBe(422);
    expect(changed.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    await (await t.createApiClient()).post('/orders', ORDER, 'key-2').expect(201);
  });

  it('refunds once when the same request arrives 15 times at once', async () => {
    const client = await t.createApiClient();
    const paid = await (await openCheckout(client)).pay();
    const paymentId = paid.body.data.payment.id;
    const results = await Promise.all(
      Array.from({ length: 15 }, () =>
        client.post('/refunds', { paymentId, amount: 1_000 }, 'refund-key'),
      ),
    );
    for (const { status } of results) expect([201, 409]).toContain(status);
    expect(results.some((r) => r.status === 201)).toBe(true);
    const payment = await client.get(`/payments/${paymentId}`);
    expect(payment.body.data.refundedAmount).toBe(1_000);
    expect(payment.body.data.refunds).toHaveLength(1);
  });

  it('continues the same refund after a crash instead of starting a second one', async () => {
    const client = await t.createApiClient();
    const paid = await (await openCheckout(client)).pay();
    const body = { paymentId: paid.body.data.payment.id, amount: 1_000 };
    const sandbox = t.engine.providers.SANDBOX;
    const refund = async () => Promise.reject(new Error('server stopped'));
    const providers = { ...t.engine.providers, SANDBOX: { ...sandbox, refund } };
    const crashing = createApp({ ...t, engine: { ...t.engine, providers } });
    await supertest(crashing)
      .post('/api/v1/refunds')
      .set({ Authorization: `Bearer ${client.secret}`, 'Idempotency-Key': 'crash' })
      .send(body)
      .expect(500);
    const retry = await client.post('/refunds', body, 'crash').expect(201);
    expect(retry.body.data.status).toBe('SUCCEEDED');
    expect(await t.db.refund.count({ where: { paymentId: body.paymentId } })).toBe(1);
  });

  it('frees the key after a refusal, and never stores a checkout link', async () => {
    const client = await t.createApiClient();
    await client.post('/checkout/sessions', { orderId: 'ord_missing' }, 'key-3').expect(404);
    const order = await client.post('/orders', ORDER);
    const body = { orderId: order.body.data.id };
    const first = await client.post('/checkout/sessions', body, 'key-3').expect(201);
    const again = await client.post('/checkout/sessions', body, 'key-3').expect(201);
    expect(again.body.data.url).toBe(first.body.data.url);
    const token = new URL(first.body.data.url).hash.slice(1);
    const records = await t.db.idempotencyRecord.findMany();
    expect(JSON.stringify(records)).not.toContain(token);
  });
});

describe('API keys', () => {
  it('refuses missing, wrong, revoked, expired and live keys', async () => {
    const client = await t.createApiClient();
    const list = (auth?: string) => {
      const req = supertest(t.app).get('/api/v1/payments').set('X-Forwarded-For', '192.0.2.77');
      return auth ? req.set('Authorization', auth) : req;
    };
    expect((await list()).body.error.code).toBe('INVALID_API_KEY');
    await list(`Bearer fp_test_sk_${'a'.repeat(40)}`).expect(401);
    const live = await list(`Bearer fp_live_sk_${'a'.repeat(40)}`);
    expect(live.body.error.code).toBe('LIVE_MODE_DISABLED');
    await client.get('/payments').expect(200);
    const change = (data: object) => t.db.apiKey.update({ where: { id: client.keyId }, data });
    await change({ expiresAt: new Date(Date.now() - 1) });
    await client.get('/payments').expect(401);
    await change({ expiresAt: null, revokedAt: new Date() });
    await client.get('/payments').expect(401);
  });

  it('honours permission scopes', async () => {
    const client = await t.createApiClient(['payments:read']);
    await client.get('/payments').expect(200);
    const res = await client.post('/orders', ORDER);
    expect(res.body.error.code).toBe('INSUFFICIENT_SCOPE');
  });

  it('stops working when the merchant is suspended, and so does checkout', async () => {
    const client = await t.createApiClient();
    const checkout = await openCheckout(client);
    await t.db.merchant.update({
      where: { id: client.merchantId },
      data: { status: 'SUSPENDED' },
    });
    await client.get('/payments').expect(403);
    expect((await checkout.pay()).body.error.code).toBe('MERCHANT_SUSPENDED');
  });

  it("cannot reach another merchant's records", async () => {
    const a = await t.createApiClient();
    const b = await t.createApiClient();
    const checkout = await openCheckout(a);
    const paymentId = (await checkout.pay()).body.data.payment.id;
    const refund = await a.post('/refunds', { paymentId, amount: 100 });
    for (const path of [
      `/orders/${checkout.orderId}`,
      `/payments/${paymentId}`,
      `/refunds/${refund.body.data.id}`,
    ]) {
      await a.get(path).expect(200);
      await b.get(path).expect(404);
    }
    await b.post('/refunds', { paymentId }).expect(404);
    await b.post('/checkout/sessions', { orderId: checkout.orderId }).expect(404);
    expect((await b.get('/payments')).body.data).toEqual([]);
  });

  it('checks input and pages', async () => {
    const client = await t.createApiClient();
    for (const bad of [
      { ...ORDER, amount: 499.5 },
      { ...ORDER, amount: '49900' },
      { ...ORDER, amount: 0 },
      { ...ORDER, currency: 'XYZ' },
      { ...ORDER, status: 'PAID' },
    ]) {
      expect((await client.post('/orders', bad)).body.error.code).toBe('VALIDATION_FAILED');
    }
    await client.get('/payments?cursor=nonsense').expect(400);
  });
});
