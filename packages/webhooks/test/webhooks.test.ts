import { randomBytes } from 'node:crypto';
import type { LookupAddress } from 'node:dns';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WEBHOOK_EVENTS, type CreateWebhookInput } from '@forgepay/contracts';
import { createDatabase, newId, type Database, type TenantScope } from '@forgepay/db';
import { prepareTestDatabase } from '@forgepay/db/testing';
import { createOrder, createRefund, payOrder, type Engine } from '@forgepay/engine';
import { createProviders } from '@forgepay/providers';
import { createSecretBox } from '@forgepay/queue';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  checkWebhookUrl,
  createSender,
  createWebhooks,
  FAILING_LIMIT_MS,
  isPublicAddress,
  MAX_ATTEMPTS,
  retryDelayMs,
  signWebhook,
  verifyWebhook,
  type Outcome,
  type Send,
} from '../src/index.ts';

const OPENSSL = 'f11eff4d5f07ebb28e4df59564d266a04fa76e6dd3c7e736207d3b40e5d8bc54';

describe('signatures', () => {
  const now = new Date('2026-12-22T10:00:00Z');
  const secret = 'whsec_test';
  const header = signWebhook(secret, '{"a":1}', now);

  it('matches a value worked out separately with openssl', () => {
    // printf '%s' '1797933600.{"a":1}' | openssl dgst -sha256 -hmac whsec_test
    expect(header).toBe(`t=1797933600,v1=${OPENSSL}`);
  });

  it('refuses a changed body, another secret, an edited time and an old request', () => {
    expect(verifyWebhook(secret, '{"a":1}', header, now)).toBe(true);
    expect(verifyWebhook(secret, '{"a":2}', header, now)).toBe(false);
    expect(verifyWebhook('other', '{"a":1}', header, now)).toBe(false);
    const edited = header.replace('1797933600', '1797933601');
    expect(verifyWebhook(secret, '{"a":1}', edited, now)).toBe(false);
    const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);
    expect(verifyWebhook(secret, '{"a":1}', header, later(299))).toBe(true);
    expect(verifyWebhook(secret, '{"a":1}', header, later(301))).toBe(false);
    expect(verifyWebhook(secret, '{"a":1}', 'nonsense', now)).toBe(false);
  });
});

describe('safe addresses', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '255.255.255.255',
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '::ffff:a9fe:a9fe',
    '64:ff9b::7f00:1',
    'fd00::1',
    'fe80::1',
    '2002:7f00:1::',
    '2001:db8::1',
    'not-an-address',
  ])('treats %s as private', (address) => expect(isPublicAddress(address)).toBe(false));

  it.each(['1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111'])(
    'treats %s as public',
    (address) => expect(isPublicAddress(address)).toBe(true),
  );

  it.each([
    'http://shop.example/hook',
    'https://shop.example:8443/hook',
    'https://user:pass@shop.example/hook',
    'https://localhost/hook',
    'https://redis/hook',
    'https://db.internal/hook',
    'https://127.0.0.1/hook',
    'https://2130706433/hook', // 127.0.0.1 written as one number
    'https://0x7f.1/hook',
    'https://[::1]/hook',
    'https://[::ffff:10.0.0.1]/hook',
    'ftp://shop.example/hook',
    'file:///etc/passwd',
  ])('refuses %s', (url) => {
    expect(() => checkWebhookUrl(url, false)).toThrow();
  });

  it('accepts an ordinary address, and local ones only for development', () => {
    expect(checkWebhookUrl('https://shop.example/hook?a=1', false)).toBe(
      'https://shop.example/hook?a=1',
    );
    expect(checkWebhookUrl('http://localhost:3001/hook', true)).toBe('http://localhost:3001/hook');
    expect(() => checkWebhookUrl('ftp://localhost/hook', true)).toThrow();
  });
});

type Received = { headers: IncomingMessage['headers']; body: string };
const received: Received[] = [];
let server: Server;
let port = 0;
beforeAll(async () => {
  server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    received.push({ headers: request.headers, body });
    switch (request.url) {
      case '/redirect':
        return response.writeHead(302, { Location: '/ok' }).end();
      case '/silent':
        return;
      case '/drip':
        response.writeHead(200).write('start');
        return;
      case '/huge':
        return response.end(`a\0${'x'.repeat(5_000_000)}`);
      default:
        return response.end('thanks');
    }
  }).listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server?.closeAllConnections();
  server?.close();
});

describe('sending', () => {
  const request = (url: string, attemptNumber = 1) => ({
    url,
    attemptNumber,
    headers: {},
    body: '{}',
  });
  const local = (path: string) => request(`http://127.0.0.1:${port}${path}`);
  const send = createSender({ allowPrivate: true, timeoutMs: 400 });

  it('counts only 2xx answers as success and does not follow redirects', async () => {
    received.length = 0;
    expect(await send(local('/ok'))).toMatchObject({ ok: true, responseBody: 'thanks' });
    expect(await send(local('/redirect'))).toMatchObject({ ok: false, responseStatus: 302 });
    expect(received).toHaveLength(2);
  });

  it('gives up on slow servers and keeps only the start of a large answer', async () => {
    expect(await send(local('/silent'))).toMatchObject({
      ok: false,
      responseStatus: null,
      errorMessage: 'No answer within 0.4 seconds',
    });
    expect(await send(local('/drip'))).toMatchObject({ ok: true, responseBody: 'start' });
    const huge = await send(local('/huge'));
    expect(huge.ok).toBe(true);
    expect(huge.responseBody).toHaveLength(1_999);
  });

  it('never connects to a private address, however it is reached', async () => {
    received.length = 0;
    const reaching = (...addresses: string[]) =>
      createSender({
        allowPrivate: false,
        timeoutMs: 400,
        resolve: (_host, _options, callback) =>
          callback(
            null,
            addresses.map((address): LookupAddress => ({ address, family: 4 })),
          ),
      });
    const refused = { ok: false, errorMessage: 'Refused: the address leads to a private network' };
    const byName = request(`http://harmless.example:${port}/ok`);
    expect(await reaching('127.0.0.1')(byName)).toMatchObject(refused);
    expect(await reaching('1.1.1.1', '127.0.0.1')(byName)).toMatchObject(refused);
    expect(await reaching()(local('/ok'))).toMatchObject(refused);
    expect(received).toHaveLength(0);
  });

  it('offers practice addresses that need no server', async () => {
    const guarded = createSender({ allowPrivate: false });
    const practice = (path: string, attempt = 1) =>
      guarded(request(`https://sandbox.forgepay.test${path}`, attempt));
    expect((await practice('/ok')).ok).toBe(true);
    expect((await practice('/fail')).ok).toBe(false);
    expect((await practice('/recover', 2)).ok).toBe(false);
    expect((await practice('/recover', 3)).ok).toBe(true);
  });
});

describe('delivery', () => {
  let db: Database;
  let scope: TenantScope;
  let engine: Engine;
  let now: Date;
  let scheduled: { id: string; at: Date }[];
  let outcomes: boolean[];
  let sent: Parameters<Send>[0][];
  const box = createSecretBox(randomBytes(32).toString('hex'));

  const send: Send = async (request): Promise<Outcome> => {
    sent.push(request);
    const ok = outcomes.shift() ?? true;
    return { ok, responseStatus: ok ? 200 : 500, responseBody: null, errorMessage: null };
  };
  const webhooks = () =>
    createWebhooks({
      engine,
      box,
      send,
      allowPrivate: false,
      schedule: async (id, at) => void scheduled.push({ id, at }),
    });
  const endpoint = (input: Partial<CreateWebhookInput> = {}, target = scope) =>
    webhooks().create(target, newId('webhookEndpoint'), {
      url: 'https://shop.example/hook',
      events: [...WEBHOOK_EVENTS],
      ...input,
    });
  const newMerchant = async (): Promise<TenantScope> => {
    const { id } = await db.merchant.create({ data: { id: newId('merchant'), name: 'Shop' } });
    return { merchantId: id, mode: 'TEST' };
  };
  async function pay(target = scope) {
    const input = { amount: 500, currency: 'INR' as const, metadata: {} };
    const order = await createOrder(engine, target, newId('order'), input);
    return payOrder(engine, target, order.id, 'card_success');
  }
  const attempts = (endpointId: string) =>
    db.webhookDelivery.findMany({ where: { endpointId }, orderBy: { attemptNumber: 'asc' } });

  beforeAll(async () => {
    db = createDatabase(await prepareTestDatabase('webhooks'));
  });
  afterAll(() => db?.$disconnect());
  beforeEach(async () => {
    now = new Date();
    engine = { db, clock: () => now, providers: createProviders(db, { timeoutMs: 0 }) };
    scope = await newMerchant();
    scheduled = [];
    outcomes = [];
    sent = [];
  });

  it('delivers every event once, signed, with the same body the API would give', async () => {
    let announced = 0;
    engine.onEvents = () => announced++;
    const { id } = await endpoint();
    const payment = await pay();
    await createRefund(engine, scope, newId('refund'), { paymentId: payment.id, amount: 100 });
    expect(announced).toBeGreaterThanOrEqual(3);

    await Promise.all([webhooks().dispatch(), webhooks().dispatch(), webhooks().dispatch()]);
    // Every job runs twice, as can happen after a crash.
    await Promise.all([...scheduled, ...scheduled].map((job) => webhooks().deliver(job.id)));
    const types = sent.map(({ body }) => JSON.parse(body).type).sort();
    expect(types).toEqual([
      'payment.authorised',
      'payment.created',
      'payment.succeeded',
      'refund.created',
      'refund.succeeded',
    ]);
    const secret = await webhooks().revealSecret(scope, id);
    for (const { body, headers } of sent) {
      expect(verifyWebhook(secret, body, headers['ForgePay-Signature']!, now)).toBe(true);
      expect(JSON.parse(body).id).toBe(headers['ForgePay-Event-Id']);
    }
    const succeeded = sent
      .map(({ body }) => JSON.parse(body))
      .find((e) => e.type === 'payment.succeeded');
    expect(succeeded.data).toMatchObject({ id: payment.id, status: 'CAPTURED', amount: 500 });
  });

  it('lets several workers share the events without clashing', async () => {
    await endpoint();
    await Promise.all(Array.from({ length: 8 }, () => db.$queryRaw`SELECT 1`)); // warm up
    for (let round = 0; round < 5; round++) {
      await Promise.all([pay(), pay(), pay(), pay()]);
      const counts = await Promise.all(Array.from({ length: 6 }, () => webhooks().dispatch()));
      expect(counts.reduce((a, b) => a + b)).toBe(12);
    }
    expect(scheduled).toHaveLength(60);
  });

  it('sends only chosen events, only to their own merchant, and none from the past', async () => {
    const other = await newMerchant();
    await endpoint({}, other);
    await pay(); // before this merchant has a webhook
    now = new Date(now.getTime() + 1000);
    const mine = await endpoint({ events: ['payment.succeeded'] });
    const off = await endpoint();
    await webhooks().update(scope, off.id, { enabled: false });
    await pay();
    await webhooks().dispatch();
    expect(scheduled).toHaveLength(1);
    expect(await attempts(mine.id)).toHaveLength(1);
  });

  it('waits longer after each failure, then gives up', async () => {
    const { id } = await endpoint({ events: ['payment.succeeded'] });
    await pay();
    await webhooks().dispatch();
    outcomes = Array.from({ length: 20 }, () => false);
    const waits: number[] = [];
    for (let i = 0; i < scheduled.length; i++) {
      const { id: deliveryId, at } = scheduled[i]!;
      waits.push(at.getTime() - now.getTime());
      now = at;
      await webhooks().deliver(deliveryId);
    }
    expect(waits).toHaveLength(MAX_ATTEMPTS);
    waits.slice(1).forEach((wait, index) => {
      expect(wait).toBeGreaterThanOrEqual(10_000 * 4 ** index);
      expect(wait).toBeLessThanOrEqual(11_000 * 4 ** index);
    });
    const rows = await attempts(id);
    expect(rows.map((row) => row.status)).toEqual([
      ...Array(MAX_ATTEMPTS - 1).fill('FAILED'),
      'DEAD',
    ]);
    expect(new Set(sent.map(({ body }) => body)).size).toBe(1);

    // Sending by hand still works after that.
    outcomes = [true];
    const again = await webhooks().resend(scope, rows[0]!.id);
    expect(again.attemptNumber).toBe(MAX_ATTEMPTS + 1);
    await webhooks().deliver(again.id);
    expect((await attempts(id)).at(-1)!.status).toBe('SUCCEEDED');
  });

  it('brings a waiting retry forward instead of sending twice', async () => {
    const { id } = await endpoint({ events: ['payment.succeeded'] });
    await pay();
    await webhooks().dispatch();
    outcomes = [false];
    await webhooks().deliver(scheduled[0]!.id);
    const [first, second] = await attempts(id);
    const results = await Promise.all([1, 2, 3].map(() => webhooks().resend(scope, first!.id)));
    expect(new Set(results.map((row) => row.id))).toEqual(new Set([second!.id]));
    await Promise.all(results.map((row) => webhooks().deliver(row.id)));
    expect(sent).toHaveLength(2);
  });

  it('finds lost jobs, and ones whose worker stopped half-way', async () => {
    await endpoint({ events: ['payment.succeeded'] });
    await pay();
    await webhooks().dispatch();
    const { id } = scheduled[0]!;
    scheduled = [];
    await db.webhookDelivery.update({ where: { id }, data: { startedAt: now } });
    now = new Date(now.getTime() + 30_000);
    await webhooks().sweep();
    expect(scheduled.map((job) => job.id)).not.toContain(id);
    now = new Date(now.getTime() + 31_000);
    await webhooks().sweep();
    expect(scheduled.map((job) => job.id)).toContain(id);
    await webhooks().deliver(id);
    expect(sent).toHaveLength(1);
  });

  it('stops when the webhook is switched off, and rotates its secret', async () => {
    const { id } = await endpoint({ events: ['payment.succeeded'] });
    await pay();
    await webhooks().dispatch();
    await webhooks().update(scope, id, { enabled: false });
    await webhooks().deliver(scheduled[0]!.id);
    expect(sent).toHaveLength(0);
    expect((await attempts(id)).map((row) => row.status)).toEqual(['DEAD']);
    await expect(webhooks().resend(scope, scheduled[0]!.id)).rejects.toThrow(
      'Switch this webhook on',
    );

    const before = await webhooks().revealSecret(scope, id);
    const after = await webhooks().rotateSecret(scope, id);
    expect(after).not.toBe(before);
    expect(await webhooks().revealSecret(scope, id)).toBe(after);
    const stored = await db.webhookEndpoint.findUniqueOrThrow({ where: { id } });
    expect(stored.encryptedSecret).not.toContain(after);
  });

  it('switches off a webhook that has failed for days, and says why', async () => {
    const { id } = await endpoint({ events: ['payment.succeeded'] });
    /** One event whose attempts all fail, until ForgePay gives up. */
    async function failOnce() {
      const from = scheduled.length;
      await pay();
      await webhooks().dispatch();
      outcomes = Array.from({ length: MAX_ATTEMPTS }, () => false);
      for (let i = from; i < scheduled.length; i++) {
        now = scheduled[i]!.at;
        await webhooks().deliver(scheduled[i]!.id);
      }
      outcomes = [];
    }
    const state = () => webhooks().get(scope, id);

    await failOnce();
    expect(await state()).toMatchObject({ enabled: true, disabledReason: null });

    // One success starts the count again.
    now = new Date(now.getTime() + FAILING_LIMIT_MS);
    await pay();
    await webhooks().dispatch();
    await webhooks().deliver(scheduled.at(-1)!.id);
    await failOnce();
    expect((await state()).enabled).toBe(true);

    // After a quiet week, a first failure alone changes nothing.
    now = new Date(now.getTime() + FAILING_LIMIT_MS);
    await pay();
    await webhooks().dispatch();
    outcomes = [false];
    await webhooks().deliver(scheduled.at(-1)!.id);
    expect((await state()).enabled).toBe(true);

    await failOnce();
    expect(await state()).toMatchObject({ enabled: false, disabledReason: 'FAILING' });

    const on = await webhooks().update(scope, id, { enabled: true });
    expect(on).toMatchObject({ enabled: true, disabledReason: null });
    await failOnce();
    expect((await state()).enabled).toBe(true);
    const off = await webhooks().update(scope, id, { enabled: false });
    expect(off.disabledReason).toBe('MANUAL');
  });

  it('allows ten active webhooks, even when created at the same moment', async () => {
    const results = await Promise.allSettled(Array.from({ length: 14 }, () => endpoint()));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(10);
  });

  it('adds some randomness to the waits', () => {
    expect(retryDelayMs(1, 0)).toBe(10_000);
    expect(retryDelayMs(1, 1)).toBe(11_000);
    expect(retryDelayMs(3, 0)).toBe(160_000);
  });
});
