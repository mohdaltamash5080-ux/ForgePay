import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createDatabase, newId, type Database, type TenantScope } from '@forgepay/db';
import { prepareTestDatabase } from '@forgepay/db/testing';
import { createOrder, getPayment, payOrder, type Engine } from '@forgepay/engine';
import { createProviders } from '@forgepay/providers';
import {
  connectProducer,
  connectWorker,
  createProducer,
  createSecretBox,
  createWebhookQueue,
  type Email,
  type Producer,
} from '@forgepay/queue';
import type { Redis } from 'ioredis';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startWorkers } from '../src/index.ts';

const SECRET = randomBytes(32).toString('hex');
// Redis database 14 is reserved for these tests.
const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
redisUrl.pathname = '/14';

let db: Database;
let engine: Engine;
let scope: TenantScope;
let producerConnection: Redis;
let workerConnection: Redis;
let producer: Producer;
let workers: Awaited<ReturnType<typeof startWorkers>> | undefined;
let offset = 0;
const sent: Email[] = [];

beforeAll(async () => {
  db = createDatabase(await prepareTestDatabase('worker'));
  const clock = () => new Date(Date.now() + offset);
  engine = { db, clock, providers: createProviders(db, { clock, timeoutMs: 0 }) };
  const merchant = await db.merchant.create({ data: { id: newId('merchant'), name: 'Shop' } });
  scope = { merchantId: merchant.id, mode: 'TEST' };
  producerConnection = connectProducer(redisUrl.href);
  workerConnection = connectWorker(redisUrl.href);
  await producerConnection.flushdb();
  producer = createProducer(producerConnection, SECRET);
});

afterAll(async () => {
  await workers?.close();
  await producer?.close();
  producerConnection?.disconnect();
  workerConnection?.disconnect();
  await db?.$disconnect();
});

const start = () =>
  startWorkers({
    engine,
    connection: workerConnection,
    appSecret: SECRET,
    sendMail: async (email) => void sent.push(email),
    allowPrivateWebhooks: true,
    timetableCheckMs: 300,
    logger: pino({ level: 'silent' }),
  });

describe('secret box', () => {
  it('opens only with the same secret and only if untouched', () => {
    const box = createSecretBox(SECRET);
    const sealed = box.seal('hello');
    expect(box.open(sealed)).toBe('hello');
    expect(box.seal('hello')).not.toBe(sealed);
    expect(() => createSecretBox(`${SECRET}x`).open(sealed)).toThrow();
    const bytes = Buffer.from(sealed, 'base64url');
    bytes[bytes.length - 1]! ^= 1;
    expect(() => box.open(bytes.toString('base64url'))).toThrow();
  });
});

describe('jobs', () => {
  it('delivers email, with its content encrypted while it waits in Redis', async () => {
    const email = { to: 'a@example.test', subject: 'Reset', text: 'link #token=TOPSECRET' };
    await producer.sendEmail(email);
    let stored = '';
    for (const key of await producerConnection.keys('bull:email:*')) {
      if ((await producerConnection.type(key)) === 'hash') {
        stored += JSON.stringify(await producerConnection.hgetall(key));
      }
    }
    expect(stored).toContain('sealed');
    expect(stored).not.toContain('TOPSECRET');
    expect(stored).not.toContain('a@example.test');

    workers = await start();
    await vi.waitFor(() => expect(sent).toEqual([email]), { timeout: 10_000 });
  });

  it('expires an unpaid payment when its timer goes off', async () => {
    const input = { amount: 500, currency: 'INR' as const, metadata: {} };
    const order = await createOrder(engine, scope, newId('order'), input);
    const payment = await payOrder(engine, scope, order.id, 'upi_timeout');
    offset = 16 * 60_000;
    await producer.scheduleExpiry({ paymentId: payment.id, ...scope }, new Date());
    await vi.waitFor(
      async () => {
        const { status } = await getPayment(engine, scope, payment.id);
        expect(status).toBe('EXPIRED');
      },
      { timeout: 10_000, interval: 100 },
    );
  });

  it('delivers a webhook within moments, from payment to a real server', async () => {
    offset = 0; // the test above moved the clock forward
    const bodies: string[] = [];
    const server = createServer(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      bodies.push(body);
      response.end();
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const queue = createWebhookQueue(producerConnection);
    const box = createSecretBox(SECRET);
    await db.webhookEndpoint.create({
      data: {
        id: newId('webhookEndpoint'),
        ...scope,
        url: `http://127.0.0.1:${port}/hook`,
        events: ['payment.succeeded'],
        encryptedSecret: box.seal('whsec_x'),
        createdAt: new Date(0),
      },
    });
    const input = { amount: 500, currency: 'INR' as const, metadata: {} };
    const order = await createOrder(engine, scope, newId('order'), input);
    const announcing = { ...engine, onEvents: () => void queue.announceEvents() };
    const payment = await payOrder(announcing, scope, order.id, 'card_success');
    await vi.waitFor(() => expect(bodies).toHaveLength(1), { timeout: 5_000 });
    expect(JSON.parse(bodies[0]!)).toMatchObject({
      type: 'payment.succeeded',
      data: { id: payment.id },
    });
    await queue.close();
    server.close();
  });

  it('carries on after Redis has lost everything', async () => {
    await producerConnection.flushdb();
    // The regular round leaves this behind, so it must be running again.
    await vi.waitFor(
      async () => expect(await producerConnection.get('worker:last-seen')).not.toBeNull(),
      { timeout: 18_000, interval: 200 },
    );
    const email = { to: 'b@example.test', subject: 'Hello', text: 'Again' };
    await producer.sendEmail(email);
    await vi.waitFor(() => expect(sent.at(-1)).toEqual(email), { timeout: 10_000 });
  }, 40_000);
});
