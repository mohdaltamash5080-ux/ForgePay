import { cleanUp } from '@forgepay/engine';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

const OK = 'https://sandbox.forgepay.test/ok';
const ELSEWHERE = 'https://stranger.example/hook';
const EVENTS = ['payment.succeeded'];

/** A business like the demo's, opened by a visitor. */
async function sharedShop() {
  const visitor = await t.createOwner();
  const { merchantId } = visitor;
  await t.db.merchant.update({ where: { id: merchantId }, data: { shared: true } });
  const base = `/api/internal/merchants/${merchantId}`;
  const send = (method: 'post' | 'patch', path: string, body: object) =>
    visitor.agent[method](base + path)
      .set('X-CSRF-Token', visitor.csrf())
      .send(body);
  return { ...visitor, base, send };
}

describe('the shared demo business', () => {
  it('keeps its settings, so nobody can send customers to another website', async () => {
    const shop = await sharedShop();
    await shop.send('patch', '', { returnOrigins: ['https://stranger.example'] }).expect(403);
    await shop.send('patch', '', { name: 'Something rude' }).expect(403);
  });

  it('sends webhooks only to the practice address, also through the API', async () => {
    const shop = await sharedShop();
    await shop.send('post', '/webhooks', { url: ELSEWHERE, events: EVENTS }).expect(400);
    const made = await shop.send('post', '/webhooks', { url: OK, events: EVENTS }).expect(201);
    await shop.send('patch', `/webhooks/${made.body.data.id}`, { url: ELSEWHERE }).expect(400);

    const key = await shop
      .send('post', '/api-keys', { name: 'Mine', kind: 'SECRET', scopes: ['webhooks:write'] })
      .expect(201);
    const answer = await supertest(t.app)
      .post('/api/v1/webhooks')
      .set('Authorization', `Bearer ${key.body.data.key}`)
      .set('Idempotency-Key', 'one')
      .send({ url: ELSEWHERE, events: EVENTS });
    expect(answer.status).toBe(400);
    expect(answer.body.error.code).toBe('WEBHOOK_URL_NOT_ALLOWED');
  });

  it('does not let a visitor break what the demo store needs', async () => {
    const shop = await sharedShop();
    const key = await shop
      .send('post', '/api-keys', { name: 'Store', kind: 'SECRET', scopes: ['orders:read'] })
      .expect(201);
    const hook = await shop.send('post', '/webhooks', { url: OK, events: EVENTS }).expect(201);
    const [keyId, hookId] = [key.body.data.id, hook.body.data.id];
    await t.db.apiKey.update({ where: { id: keyId }, data: { protected: true } });
    await t.db.webhookEndpoint.update({ where: { id: hookId }, data: { protected: true } });

    await shop.send('post', `/api-keys/${keyId}/revoke`, {}).expect(403);
    await shop.send('post', `/api-keys/${keyId}/rotate`, { overlapHours: 0 }).expect(403);
    await shop.send('patch', `/webhooks/${hookId}`, { enabled: false }).expect(403);
    await shop.send('post', `/webhooks/${hookId}/rotate-secret`, {}).expect(403);

    // Tidying up after visitors leaves these alone as well.
    const other = await shop
      .send('post', '/api-keys', { name: 'Visitor', kind: 'SECRET', scopes: ['orders:read'] })
      .expect(201);
    const link = await shop
      .send('post', '/payment-links', { title: 'Rude words', amount: 100, currency: 'INR' })
      .expect(201);
    const old = { createdAt: new Date(Date.now() - 25 * 3_600_000) };
    const where = { merchantId: shop.merchantId };
    await t.db.apiKey.updateMany({ where, data: old });
    await t.db.webhookEndpoint.updateMany({ where, data: old });
    await t.db.paymentLink.updateMany({ where, data: old });
    expect((await cleanUp(t.engine)).fromVisitors).toBe(2);
    const keyNow = (id: string) => t.db.apiKey.findUniqueOrThrow({ where: { id } });
    expect((await keyNow(keyId)).revokedAt).toBeNull();
    expect((await keyNow(other.body.data.id)).revokedAt).not.toBeNull();
    const stored = await t.db.paymentLink.findUniqueOrThrow({ where: { id: link.body.data.id } });
    expect(stored.status).toBe('DISABLED');
  });

  it('limits how fast one visitor can change things', async () => {
    const shop = await sharedShop();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await shop.send('patch', '', {})).status);
    expect(statuses.at(0)).toBe(403);
    expect(statuses.at(-1)).toBe(429);
  });

  it('leaves ordinary businesses as they were', async () => {
    const owner = await t.createOwner();
    const path = `/api/internal/merchants/${owner.merchantId}`;
    await owner.agent
      .patch(path)
      .set('X-CSRF-Token', owner.csrf())
      .send({ name: 'New name' })
      .expect(200);
  });
});
