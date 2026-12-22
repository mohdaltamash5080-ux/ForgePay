import {
  checkoutConfigBody,
  newCheckoutSessionBody,
  newWebhookBody,
  orderBody,
  paymentBody,
  paymentDetailBody,
  paymentLinkBody,
  refundBody,
  webhookBody,
} from '@forgepay/contracts';
import { OPERATIONS, PUBLIC_ERRORS } from '@forgepay/contracts/openapi';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
type Person = Awaited<ReturnType<TestApp['createOwner']>>;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

/** Calls a dashboard route as someone, for their own business unless told otherwise. */
const as = (person: Person, merchantId = person.merchantId) => {
  const url = (path: string) => `/api/internal/merchants/${merchantId}${path}`;
  const change =
    (method: 'post' | 'patch') =>
    (path: string, body: object = {}) =>
      person.agent[method](url(path)).set('X-CSRF-Token', person.csrf()).send(body);
  return {
    get: (path: string) => person.agent.get(url(path)),
    post: change('post'),
    patch: change('patch'),
  };
};
const v1 = (key: string, path: string) =>
  supertest(t.app).get(`/api/v1${path}`).set('Authorization', `Bearer ${key}`);

const HOOK = { url: 'https://shop.example/hook', events: ['payment.succeeded'] };
const LINK = { title: 'Pottery class', amount: 75_000, currency: 'INR' };

describe('API keys', () => {
  const SECRET_KEY = { name: 'Server', kind: 'SECRET', scopes: ['payments:read'] };

  it('shows a secret key once, stores only its hash, and enforces its permissions', async () => {
    const owner = await t.createOwner();
    const made = await as(owner).post('/api-keys', SECRET_KEY).expect(201);
    const { key, id } = made.body.data;
    expect(key).toMatch(/^fp_test_sk_[A-Za-z0-9]{40}$/);
    await v1(key, '/payments').expect(200);
    const refused = await v1(key, '/webhooks').expect(403);
    expect(refused.body.error.code).toBe('INSUFFICIENT_SCOPE');

    const list = await as(owner).get('/api-keys').expect(200);
    expect(list.body.data).toMatchObject([{ id, display: key.slice(0, 15), status: 'ACTIVE' }]);
    expect(list.body.data[0].lastUsedAt).not.toBeNull();
    expect(JSON.stringify(list.body)).not.toContain(key);
    const stored = JSON.stringify([
      await t.db.apiKey.findUnique({ where: { id } }),
      await t.db.auditLog.findMany({ where: { targetId: id } }),
    ]);
    expect(stored).not.toContain(key);
    expect(stored).toContain('api_key.created');
    expect(t.logLines.join('')).not.toContain(key);
  });

  it('replaces a key, keeping the old one for a while or stopping it at once', async () => {
    const owner = await t.createOwner();
    const make = async () => (await as(owner).post('/api-keys', SECRET_KEY)).body.data;
    const first = await make();
    const next = await as(owner)
      .post(`/api-keys/${first.id}/rotate`, { overlapHours: 24 })
      .expect(201);
    expect(next.body.data).toMatchObject({ name: 'Server', scopes: ['payments:read'] });
    await v1(first.key, '/payments').expect(200);
    await v1(next.body.data.key, '/payments').expect(200);
    await as(owner).post(`/api-keys/${first.id}/rotate`, { overlapHours: 0 }).expect(400);
    await t.db.apiKey.update({ where: { id: first.id }, data: { expiresAt: new Date() } });
    await v1(first.key, '/payments').expect(401);

    const second = await make();
    const both = await Promise.all(
      [1, 2].map(() => as(owner).post(`/api-keys/${second.id}/rotate`, { overlapHours: 0 })),
    );
    expect(both.map((res) => res.status).sort()).toEqual([201, 400]);
    await v1(second.key, '/payments').expect(401);
  });

  it('stops a revoked key at once', async () => {
    const owner = await t.createOwner();
    const { id, key } = (await as(owner).post('/api-keys', SECRET_KEY)).body.data;
    await as(owner).post(`/api-keys/${id}/revoke`).expect(200);
    const res = await v1(key, '/payments').expect(401);
    expect(res.body.error.code).toBe('INVALID_API_KEY');
  });

  it('keeps public and secret keys apart', async () => {
    const owner = await t.createOwner('Clay House');
    const made = await as(owner).post('/api-keys', { name: 'Website', kind: 'PUBLIC' });
    const { key, display } = made.body.data;
    expect(display).toBe(key);
    const config = await v1(key, '/checkout/config').set('Origin', 'https://any.example');
    expect(config.status).toBe(200);
    expect(config.headers['access-control-allow-origin']).toBe('*');
    expect(checkoutConfigBody.parse(config.body.data).merchantName).toBe('Clay House');

    await v1(key, '/payments').expect(401);
    const { key: secret } = (await as(owner).post('/api-keys', SECRET_KEY)).body.data;
    await v1(secret, '/checkout/config').expect(401);
    const other = await v1(secret, '/payments').set('Origin', 'https://any.example');
    expect(other.headers).not.toHaveProperty('access-control-allow-origin');
  });

  it('checks what is asked for', async () => {
    const owner = await t.createOwner();
    await as(owner).post('/api-keys', { name: 'A', kind: 'SECRET', scopes: [] }).expect(400);
    await as(owner)
      .post('/api-keys', { ...SECRET_KEY, scopes: ['admin'] })
      .expect(400);
    await as(owner)
      .post('/api-keys', { ...SECRET_KEY, kind: 'PUBLIC' })
      .expect(400);
    const many = await Promise.all(
      Array.from({ length: 23 }, () => as(owner).post('/api-keys', SECRET_KEY)),
    );
    expect(many.filter((res) => res.status === 201)).toHaveLength(20);
    expect(many.find((res) => res.status !== 201)!.body.error.code).toBe('LIMIT_REACHED');
  });
});

describe('who may do what', () => {
  it('lets members look but not change keys and webhooks', async () => {
    const owner = await t.createOwner();
    const member = as(await t.addMember(owner.merchantId, 'MEMBER'), owner.merchantId);
    const key = (await as(owner).post('/api-keys', { name: 'W', kind: 'PUBLIC' })).body.data;
    const hook = (await as(owner).post('/webhooks', HOOK)).body.data;
    await member.get('/api-keys').expect(200);
    const seen = await member.get('/webhooks').expect(200);
    expect(JSON.stringify(seen.body)).not.toContain(hook.secret);
    await member.post('/api-keys', { name: 'W', kind: 'PUBLIC' }).expect(403);
    await member.post(`/api-keys/${key.id}/rotate`, { overlapHours: 0 }).expect(403);
    await member.post(`/api-keys/${key.id}/revoke`).expect(403);
    await member.post('/webhooks', HOOK).expect(403);
    await member.patch(`/webhooks/${hook.id}`, { enabled: false }).expect(403);
    await member.post(`/webhooks/${hook.id}/rotate-secret`).expect(403);
    await member.post(`/webhooks/${hook.id}/test`).expect(403);
    await member.post('/payment-links', LINK).expect(201);
  });

  it("hides every one of another business's records", async () => {
    const [owner, stranger] = [await t.createOwner(), await t.createOwner()];
    const key = (await as(owner).post('/api-keys', { name: 'W', kind: 'PUBLIC' })).body.data;
    const hook = (await as(owner).post('/webhooks', HOOK)).body.data;
    const link = (await as(owner).post('/payment-links', LINK)).body.data;
    const delivery = (await as(owner).post(`/webhooks/${hook.id}/test`).expect(201)).body.data;

    // Their own business in the address, someone else's record at the end.
    const own = as(stranger);
    const attempts = [
      own.post(`/api-keys/${key.id}/revoke`),
      own.post(`/api-keys/${key.id}/rotate`, { overlapHours: 0 }),
      own.get(`/webhooks/${hook.id}`),
      own.patch(`/webhooks/${hook.id}`, { enabled: false }),
      own.post(`/webhooks/${hook.id}/rotate-secret`),
      own.post(`/webhooks/${hook.id}/test`),
      own.get(`/webhooks/${hook.id}/deliveries`),
      own.get(`/webhook-deliveries/${delivery.id}`),
      own.post(`/webhook-deliveries/${delivery.id}/resend`),
      own.patch(`/payment-links/${link.id}`, { enabled: false }),
      // The other business in the address.
      as(stranger, owner.merchantId).get('/api-keys'),
      as(stranger, owner.merchantId).get('/webhooks'),
      as(stranger, owner.merchantId).get('/payment-links'),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(404);
    const theirs = (
      await own.post('/api-keys', { name: 'S', kind: 'SECRET', scopes: ['payment_links:read'] })
    ).body.data;
    await v1(theirs.key, `/payment-links/${link.id}`).expect(404);
    expect((await v1(theirs.key, '/payment-links')).body.data).toEqual([]);
  });
});

describe('webhooks in the dashboard', () => {
  it('creates, tests, inspects, resends and switches off', async () => {
    const owner = await t.createOwner();
    const unsafe = { ...HOOK, url: 'https://169.254.169.254/latest' };
    const refused = await as(owner).post('/webhooks', unsafe).expect(400);
    expect(refused.body.error.code).toBe('WEBHOOK_URL_NOT_ALLOWED');

    const made = await as(owner).post('/webhooks', {
      ...HOOK,
      url: 'https://sandbox.forgepay.test/fail',
    });
    const { id, secret } = made.body.data;
    expect(secret).toMatch(/^whsec_[A-Za-z0-9]{40}$/);
    const test = (await as(owner).post(`/webhooks/${id}/test`).expect(201)).body.data;
    await t.webhooks.deliver(test.id);

    const list = await as(owner).get(`/webhooks/${id}/deliveries`).expect(200);
    expect(list.body.data.items).toMatchObject([
      { attemptNumber: 2, status: 'PENDING' },
      { attemptNumber: 1, status: 'FAILED', responseStatus: 500, eventType: 'webhook.test' },
    ]);
    const failed = await as(owner).get(`/webhooks/${id}/deliveries?status=FAILED`).expect(200);
    expect(failed.body.data.items).toHaveLength(1);
    const detail = await as(owner).get(`/webhook-deliveries/${test.id}`).expect(200);
    expect(JSON.parse(detail.body.data.requestBody).type).toBe('webhook.test');
    expect(detail.body.data.responseBody).toBe('Simulated failure');

    const again = await as(owner).post(`/webhook-deliveries/${test.id}/resend`).expect(201);
    expect(again.body.data.attemptNumber).toBe(2);
    const rotated = await as(owner).post(`/webhooks/${id}/rotate-secret`).expect(201);
    expect(rotated.body.data.secret).not.toBe(secret);
    const off = await as(owner).patch(`/webhooks/${id}`, { enabled: false }).expect(200);
    expect(off.body.data.enabled).toBe(false);
    await as(owner).post(`/webhooks/${id}/test`).expect(400);
    expect(t.logLines.join('')).not.toContain(secret);
  });
});

describe('payment link pages', () => {
  const visit = (slug: string) => supertest(t.app).get(`/api/checkout/links/${slug}`);
  const start = (slug: string, body: object = { name: 'Diya', email: 'diya@example.test' }) =>
    supertest(t.app).post(`/api/checkout/links/${slug}/start`).send(body);

  it('takes a visitor from the link to a paid order', async () => {
    const owner = await t.createOwner('Clay House');
    const link = (await as(owner).post('/payment-links', LINK).expect(201)).body.data;
    const slug = new URL(link.url).pathname.split('/').at(-1)!;
    const page = await visit(slug).expect(200);
    expect(page.body.data).toEqual({
      merchantName: 'Clay House',
      brandColor: null,
      title: 'Pottery class',
      description: null,
      amount: 75_000,
      currency: 'INR',
      status: 'ACTIVE',
    });
    await start(slug, { name: '', email: 'x' }).expect(400);
    await start(slug, { name: 'D', email: 'd@example.test', amount: 1 }).expect(400);
    const { token } = (await start(slug).expect(201)).body.data;
    const checkout = (path: string, method: 'get' | 'post') =>
      supertest(t.app)[method](`/api/checkout${path}`).set('Authorization', `Checkout ${token}`);
    expect((await checkout('/session', 'get')).body.data.order.amount).toBe(75_000);
    const paid = await checkout('/pay', 'post').send({ instrument: 'card_success' }).expect(200);
    expect(paid.body.data.status).toBe('COMPLETED');
    const list = await as(owner).get('/payment-links').expect(200);
    expect(list.body.data.items[0].paymentsCount).toBe(1);

    await as(owner).patch(`/payment-links/${link.id}`, { enabled: false }).expect(200);
    expect((await visit(slug)).body.data.status).toBe('DISABLED');
    expect((await start(slug).expect(410)).body.error.code).toBe('PAYMENT_LINK_CLOSED');
    await visit('missing').expect(404);
  });

  it('closes the links of a suspended business', async () => {
    const owner = await t.createOwner();
    const link = (await as(owner).post('/payment-links', LINK)).body.data;
    const slug = link.url.split('/').at(-1);
    const where = { id: owner.merchantId };
    await t.db.merchant.update({ where, data: { status: 'SUSPENDED' } });
    expect((await visit(slug)).body.data.status).toBe('DISABLED');
    await start(slug).expect(410);
  });
});

describe('the public API and its description', () => {
  it('answers exactly as the documentation says', async () => {
    const client = await t.createApiClient();
    const order = await client.post('/orders', { amount: 10_000, currency: 'INR' }).expect(201);
    orderBody.parse(order.body.data);
    orderBody.parse((await client.get(`/orders/${order.body.data.id}`)).body.data);
    const session = await client.post('/checkout/sessions', { orderId: order.body.data.id });
    const { url } = newCheckoutSessionBody.parse(session.body.data);
    await supertest(t.app)
      .post('/api/checkout/pay')
      .set('Authorization', `Checkout ${new URL(url).hash.slice(1)}`)
      .send({ instrument: 'card_success' })
      .expect(200);
    const [payment] = (await client.get('/payments')).body.data;
    paymentBody.parse(payment);
    const refund = await client.post('/refunds', { paymentId: payment.id, amount: 100 });
    refundBody.parse(refund.body.data);
    refundBody.parse((await client.get(`/refunds/${refund.body.data.id}`)).body.data);
    paymentDetailBody.parse((await client.get(`/payments/${payment.id}`)).body.data);

    const link = await client.post('/payment-links', LINK, 'link-1').expect(201);
    paymentLinkBody.parse(link.body.data);
    expect((await client.post('/payment-links', LINK, 'link-1')).body).toEqual(link.body);
    const links = await client.get('/payment-links');
    expect(links.body).toEqual({ data: [link.body.data], nextCursor: null });
    paymentLinkBody.parse((await client.get(`/payment-links/${link.body.data.id}`)).body.data);

    const hook = await client.post('/webhooks', HOOK, 'hook-1').expect(201);
    const { secret } = newWebhookBody.parse(hook.body.data);
    expect((await client.post('/webhooks', HOOK, 'hook-1')).body).toEqual(hook.body);
    const saved = await t.db.idempotencyRecord.findMany({ where: { key: 'hook-1' } });
    expect(JSON.stringify(saved)).not.toContain(secret);
    const hooks = await client.get('/webhooks');
    webhookBody.parse(hooks.body.data[0]);
    expect(hooks.body.data).toHaveLength(1);
  });

  it('describes every route, its permission and its errors', async () => {
    const { body } = await supertest(t.app).get('/api/v1/openapi.json').expect(200);
    expect(body.openapi).toBe('3.1.0');
    const described = Object.entries(body.paths).flatMap(([path, methods]) =>
      Object.keys(methods as object).map((method) => `${method} ${path}`),
    );
    expect(described).toHaveLength(OPERATIONS.length);
    const { properties, required } =
      body.paths['/orders'].post.requestBody.content['application/json'].schema;
    expect(Object.keys(properties)).toContain('metadata');
    expect(required).toEqual(['amount', 'currency']);

    // A key without permissions must be refused by exactly the documented rule.
    const powerless = await t.createApiClient(['none']);
    for (const { method, path, access } of OPERATIONS) {
      if (access === 'public') continue;
      const address = path.replace('{id}', 'x');
      const res = await (method === 'get' ? powerless.get(address) : powerless.post(address, {}));
      expect(res.body.error, `${method} ${path}`).toMatchObject({ code: 'INSUFFICIENT_SCOPE' });
      expect(res.body.error.message).toContain(`"${access}"`);
    }
    expect(new Set(PUBLIC_ERRORS.map(({ code }) => code)).size).toBe(PUBLIC_ERRORS.length);
  });
});
