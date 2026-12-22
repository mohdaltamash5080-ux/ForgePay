import type { SystemHealth } from '@forgepay/contracts';
import { payOrder, scanForRisk } from '@forgepay/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.ts';

let t: TestApp;
let admin: Awaited<ReturnType<TestApp['createAdmin']>>;
beforeAll(async () => {
  t = await createTestApp();
  admin = await t.createAdmin();
});
afterAll(() => t?.close());

/** A merchant with an API key and one successful payment. */
async function shop(amount = 50_000) {
  const client = await t.createApiClient();
  const scope = { merchantId: client.merchantId, mode: 'TEST' as const };
  const order = (await client.post('/orders', { amount, currency: 'INR' })).body.data;
  const payment = await payOrder(t.engine, scope, order.id, 'card_success');
  return { ...client, payment };
}
const audited = (action: string, merchantId?: string) =>
  t.db.auditLog.findMany({ where: { action, ...(merchantId && { merchantId }) } });

describe('access', () => {
  it('hides every admin route from everyone else, and requires a CSRF token', async () => {
    const owner = await t.createOwner();
    const reads = ['/overview', '/merchants', '/merchants/x', '/disputes', '/risk-flags'];
    for (const path of [...reads, '/audit-logs', '/health']) {
      await owner.agent.get(`/api/internal/admin${path}`).expect(404);
    }
    const writes = [
      `/merchants/${owner.merchantId}/suspend`,
      `/merchants/${owner.merchantId}/reactivate`,
      '/disputes',
      '/disputes/x/resolve',
      '/risk-flags/x/resolve',
      '/reconciliation',
    ];
    for (const path of writes) {
      const url = `/api/internal/admin${path}`;
      await owner.agent.post(url).set('X-CSRF-Token', owner.csrf()).send({}).expect(404);
      await admin.agent.post(url).send({}).expect(403);
    }
  });

  it('asks an administrator to log in again after 12 hours', async () => {
    const other = await t.createAdmin();
    await other.get('/health').expect(200);
    await t.db.session.updateMany({
      where: { userId: other.userId },
      data: { createdAt: new Date(Date.now() - 13 * 3_600_000) },
    });
    await other.get('/health').expect(401);
    await other.agent.get('/api/internal/auth/me').expect(200); // elsewhere it still counts
  });

  it('does not let an administrator act inside a business they do not belong to', async () => {
    const owner = await t.createOwner();
    await admin.agent.get(`/api/internal/merchants/${owner.merchantId}/payments`).expect(404);
  });
});

describe('merchants', () => {
  it('suspends with a reason, stops the business, and brings it back', async () => {
    const owner = await t.createOwner('Clay House');
    const { merchantId } = owner;
    await admin.send(`/merchants/${merchantId}/suspend`, { reason: ' ' }).expect(400);
    const reason = 'Sells things that never arrive';
    const res = await admin.send(`/merchants/${merchantId}/suspend`, { reason }).expect(200);
    expect(res.body.data).toMatchObject({ status: 'SUSPENDED', suspensionReason: reason });
    await admin.send(`/merchants/${merchantId}/suspend`, { reason: 'Again' }).expect(200);
    expect(await audited('merchant.suspended', merchantId)).toMatchObject([
      { actorId: admin.userId, metadata: { reason } },
    ]);

    const me = await owner.get('/me').expect(200);
    expect(me.body.data.merchants[0]).toMatchObject({
      status: 'SUSPENDED',
      suspensionReason: reason,
    });
    const change = () =>
      owner.agent
        .patch(`/api/internal/merchants/${merchantId}`)
        .set('X-CSRF-Token', owner.csrf())
        .send({ name: 'New name' });
    await change().expect(403);
    await admin.send(`/merchants/${merchantId}/reactivate`).expect(200);
    await change().expect(200);
    expect(await audited('merchant.reactivated', merchantId)).toHaveLength(1);
    await admin.send('/merchants/missing/suspend', { reason }).expect(404);
  });

  it('stops the API keys of a suspended business', async () => {
    const { merchantId, get } = await shop();
    await admin.send(`/merchants/${merchantId}/suspend`, { reason: 'Test' }).expect(200);
    const res = await get('/payments').expect(403);
    expect(res.body.error.code).toBe('MERCHANT_SUSPENDED');
  });

  it('finds businesses by name, owner and status, with their figures', async () => {
    const owner = await t.createOwner('Quiet Corner');
    const find = async (query: string) =>
      (await admin.get(`/merchants?${query}`).expect(200)).body.data.items;
    expect(await find('q=quiet%20cor')).toMatchObject([{ id: owner.merchantId, payments: 0 }]);
    expect(await find(`q=${encodeURIComponent(owner.email)}`)).toHaveLength(1);
    expect(await find('q=quiet&status=SUSPENDED')).toEqual([]);
    expect(await find('q=%25')).toEqual([]);

    const { merchantId } = await shop(12_300);
    const detail = await admin.get(`/merchants/${merchantId}`).expect(200);
    expect(detail.body.data).toMatchObject({
      payments: 1,
      volume: [{ currency: 'INR', amount: 12_300 }],
      balances: [{ currency: 'INR', amount: 12_300 }],
      apiKeys: 1,
    });
  });
});

describe('disputes', () => {
  it('opens and decides a dispute, and the merchant sees it', async () => {
    const { payment, merchantId, get } = await shop();
    const open = await admin
      .send('/disputes', { paymentId: payment.id, reason: 'NOT_RECEIVED', amount: 20_000 })
      .expect(201);
    expect((await get(`/payments/${payment.id}`)).body.data.refundableAmount).toBe(30_000);
    const list = await admin.get('/disputes?status=OPEN').expect(200);
    expect(list.body.data.items[0]).toMatchObject({
      paymentId: payment.id,
      merchant: { id: merchantId, name: 'API Shop' },
    });
    const { id } = open.body.data;
    await admin.send(`/disputes/${id}/resolve`, { outcome: 'LOST' }).expect(200);
    const again = await admin.send(`/disputes/${id}/resolve`, { outcome: 'WON' }).expect(409);
    expect(again.body.error.code).toBe('ALREADY_DECIDED');
    expect(await audited('dispute.lost', merchantId)).toHaveLength(1);
    const detail = await admin.get(`/merchants/${merchantId}`);
    expect(detail.body.data.balances).toEqual([{ currency: 'INR', amount: 30_000 }]);
    await admin.send('/disputes', { paymentId: 'nope', reason: 'NOT_RECEIVED' }).expect(404);
  });
});

describe('risk flags', () => {
  it('lists flags and records the decision once', async () => {
    const client = await t.createApiClient();
    const scope = { merchantId: client.merchantId, mode: 'TEST' as const };
    const customer = { email: 'tester@example.test' };
    for (let i = 0; i < 5; i++) {
      const order = await client.post('/orders', { amount: 100, currency: 'INR', customer });
      await payOrder(t.engine, scope, order.body.data.id, 'card_declined');
    }
    await scanForRisk(t.engine, new Date(Date.now() - 60_000));
    const [flag] = (await admin.get('/risk-flags?status=OPEN').expect(200)).body.data.items;
    expect(flag).toMatchObject({ rule: 'MANY_FAILURES', merchant: { id: client.merchantId } });
    const decide = (body: object) => admin.send(`/risk-flags/${flag.id}/resolve`, body);
    await decide({ outcome: 'CLEARED' }).expect(400);
    await decide({ outcome: 'CLEARED', note: 'Expired card' }).expect(200);
    await decide({ outcome: 'CONFIRMED', note: 'Second thoughts' }).expect(409);
    expect(await audited('risk_flag.cleared', client.merchantId)).toHaveLength(1);
  });
});

describe('overview, audit log and health', () => {
  it('adds up every business, but leaves other currencies out', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const read = async () =>
      (await admin.get(`/overview?from=${today}&to=${today}`).expect(200)).body.data;
    const before = await read();
    const [first] = [await shop(70_000), await shop(5_000)];
    const after = await read();
    expect(after.volume - before.volume).toBe(75_000);
    expect(after.successful - before.successful).toBe(2);
    expect(after.topMerchants[0]).toMatchObject({ id: first.merchantId, volume: 70_000 });
    const total = await t.db.merchant.count();
    expect(after.merchants.active + after.merchants.suspended).toBe(total);
  });

  it('searches the audit log and pages through it', async () => {
    const owner = await t.createOwner();
    const read = async (query: string) =>
      (await admin.get(`/audit-logs?${query}`).expect(200)).body.data;
    const own = await read(`q=${encodeURIComponent(owner.email)}`);
    const actions = own.items.map((log: { action: string }) => log.action);
    expect(actions).toContain('auth.login_succeeded');
    const { items } = await read(`q=${owner.merchantId}&action=auth.registered`);
    expect(items).toMatchObject([{ actor: { email: owner.email } }]);
    const first = await read('limit=5');
    const second = await read(`limit=5&cursor=${first.nextCursor}`);
    const ids = [...first.items, ...second.items].map((log: { id: string }) => log.id);
    expect(new Set(ids).size).toBe(10);
    // No password, token or key may ever have been written there.
    const everything = JSON.stringify(await t.db.auditLog.findMany());
    expect(everything).not.toMatch(/fp_test_sk_\w{20}|whsec_|correct horse/);
  });

  it('reports health, and asks for one reconciliation at a time', async () => {
    const health = async (): Promise<SystemHealth> =>
      (await admin.get('/health').expect(200)).body.data;
    expect(await health()).toMatchObject({
      database: { ok: true },
      redis: { ok: true },
      workerLastSeen: null,
      queues: { webhooks: { failed: 0 }, maintenance: { waiting: 0 } },
    });
    await admin.send('/reconciliation').expect(202);
    await admin.send('/reconciliation').expect(202);
    expect((await health()).queues!.maintenance!.waiting).toBe(1);
  });
});

describe('merchant analytics', () => {
  it('compares two periods and explains failures', async () => {
    const owner = await t.createOwner();
    const scope = { merchantId: owner.merchantId, mode: 'TEST' as const };
    const { createOrder } = await import('@forgepay/engine');
    const sell = async (at: string, amount: number, instrument = 'card_success') => {
      const engine = { ...t.engine, clock: () => new Date(at) };
      const order = await createOrder(engine, scope, t.newId('order'), {
        amount,
        currency: 'INR',
        metadata: {},
        customer: { email: 'a@example.test' },
      });
      await payOrder(engine, scope, order.id, instrument);
    };
    await sell('2026-03-08T04:00:00Z', 1_000);
    await sell('2026-03-11T04:45:00Z', 3_000);
    await sell('2026-03-12T19:00:00Z', 5_000); // already the 13th in India
    await sell('2026-03-12T05:00:00Z', 9_000, 'card_insufficient_funds');
    const res = await owner.agent
      .get(`/api/internal/merchants/${owner.merchantId}/analytics`)
      .query({ from: '2026-03-10', to: '2026-03-12', timeZone: 'Asia/Kolkata' })
      .expect(200);
    const { current, previous, failures, hours } = res.body.data;
    expect(current).toMatchObject({ volume: 3_000, successful: 1, failed: 1, average: 3_000 });
    expect(previous).toMatchObject({ from: '2026-03-07', to: '2026-03-09', volume: 1_000 });
    expect(failures).toEqual([
      {
        code: 'insufficient_funds',
        count: 1,
        message: 'There is not enough money in the account.',
      },
    ]);
    expect(hours).toHaveLength(24);
    expect(hours[10]).toEqual({ hour: 10, payments: 1, volume: 3_000 });
    const stranger = await t.createOwner();
    await stranger.agent
      .get(`/api/internal/merchants/${owner.merchantId}/analytics`)
      .query({ from: '2026-03-10', to: '2026-03-12' })
      .expect(404);
  });
});
