import supertest from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.ts';

// Input nobody would type by accident. Whatever it is, the answer must be a
// clear refusal or a harmless result, never "something went wrong on our side".

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

const NUL = String.fromCharCode(0);
const HALF = String.fromCharCode(0xd800); // half of an emoji
const b64 = (text: string) => Buffer.from(text).toString('base64url');
const TEXTS = [NUL, `a${NUL}b`, HALF, '%', '\\', "'; DROP TABLE users; --", '‮', '𝒳'.repeat(50)];
const QUERIES = [
  ...TEXTS.map((text) => ({ q: text })),
  { cursor: 'x' },
  { cursor: b64(`${NUL}|x`) },
  { cursor: b64('2026-01-01T00:00:00Z|a\0b') },
  { cursor: b64('+275760-09-13T00:00:00.000Z|x') },
  { cursor: b64('-271821-04-20T00:00:00.000Z|x') },
  { limit: '1e2' },
  { limit: '-1' },
  { limit: ['1', '2'] },
  { status: '__proto__' },
  { from: '0001-01-01', to: '0001-01-02' },
  { from: '9999-12-30', to: '9999-12-31' },
  { from: '2026-01-01', to: '2026-01-02', timeZone: '+05:30' },
  { from: '2026-01-01', to: '2026-01-02', timeZone: 'Etc/GMT+5' },
  { from: '2026-01-01', to: '2026-01-02', timeZone: NUL },
  { from: '2026-01-01', to: '2026-01-02', currency: `A${NUL}B` },
];

it('survives hostile addresses and filters on every page that reads data', async () => {
  const owner = await t.createOwner();
  const admin = await t.createAdmin();
  const client = await t.createApiClient();
  const base = `/api/internal/merchants/${owner.merchantId}`;
  const lists = [
    ...['overview', 'analytics', 'payments', 'payments.csv', 'refunds', 'customers'],
    ...['webhooks', 'payment-links', 'api-keys'],
  ];
  const problems: string[] = [];
  const check = async (name: string, request: supertest.Test) => {
    const res = await request;
    if (res.status >= 500) problems.push(`${res.status} ${name}`);
  };
  for (const query of QUERIES) {
    const name = JSON.stringify(query);
    for (const list of lists) {
      await check(`${list} ${name}`, owner.agent.get(`${base}/${list}`).query(query));
    }
    for (const list of ['overview', 'merchants', 'disputes', 'risk-flags', 'audit-logs']) {
      await check(`admin/${list} ${name}`, admin.get(`/${list}`).query(query));
    }
    for (const list of ['payments', 'payment-links', 'webhooks']) {
      await check(`v1/${list} ${name}`, client.get(`/${list}`).query(query));
    }
  }
  for (const text of TEXTS.map((text) => encodeURIComponent(text.toWellFormed()))) {
    const reads = ['payments', 'webhooks', 'webhook-deliveries'];
    for (const list of reads)
      await check(`${list}/${text}`, owner.agent.get(`${base}/${list}/${text}`));
    await check(`merchant/${text}`, owner.agent.get(`/api/internal/merchants/${text}`));
    await check(`admin/${text}`, admin.get(`/merchants/${text}`));
    for (const list of ['orders', 'payments', 'refunds', 'payment-links']) {
      await check(`v1/${list}/${text}`, client.get(`/${list}/${text}`));
    }
    await check(`link/${text}`, supertest(t.app).get(`/api/checkout/links/${text}`));
  }
  await check('broken escape', supertest(t.app).get('/api/checkout/links/%E0%A4%A'));
  expect(problems).toEqual([]);
}, 120_000);

it('survives hostile text in every form', async () => {
  const owner = await t.createOwner();
  const admin = await t.createAdmin();
  const client = await t.createApiClient();
  const post = (path: string, body: object) =>
    owner.agent
      .post(`/api/internal/merchants/${owner.merchantId}${path}`)
      .set('X-CSRF-Token', owner.csrf())
      .send(body);
  const amount = 100;
  const currency = 'INR';
  const problems: string[] = [];
  for (const [index, text] of TEXTS.entries()) {
    const customer = { email: 'a@example.test', name: text };
    const requests = {
      order: client.post('/orders', { amount, currency, description: text, customer }),
      metadata: client.post('/orders', { amount, currency, metadata: { [text || 'k']: text } }),
      link: client.post('/payment-links', { title: text, amount, currency }),
      refund: client.post('/refunds', { paymentId: text }),
      session: client.post('/checkout/sessions', { orderId: text }),
      idempotency: client.post('/orders', { amount, currency }, `k${index}`),
      key: post('/api-keys', { name: text, kind: 'PUBLIC' }),
      webhook: post('/webhooks', { url: `https://a.example/${text}`, events: ['payment.failed'] }),
      dispute: admin.send('/disputes', { paymentId: text, reason: 'NOT_RECEIVED' }),
      suspend: admin.send('/merchants/x/suspend', { reason: text }),
      login: owner.agent.post('/api/internal/auth/login').send({ email: text, password: text }),
      login2: owner.agent
        .post('/api/internal/auth/login')
        .send({ email: `a${text}@example.test`, password: text }),
    };
    for (const [name, request] of Object.entries(requests)) {
      const res = await request;
      if (res.status >= 500) problems.push(`${res.status} ${name} ${JSON.stringify(text)}`);
    }
  }
  const raw = await supertest(t.app)
    .post('/api/internal/auth/login')
    .set({ Origin: 'http://localhost:3000', 'Content-Type': 'application/json' })
    .send('{"__proto__":{"email":"x"},"constructor":1}');
  expect(raw.status).toBe(400);
  expect(problems).toEqual([]);
}, 60_000);
