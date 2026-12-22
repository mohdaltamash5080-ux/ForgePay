import type { CurrentUser } from '@forgepay/contracts';
import { createDatabase, newApiSecret, newId, type MemberRole } from '@forgepay/db';
import { createProviders } from '@forgepay/providers';
import { API_SCOPES } from '@forgepay/contracts';
import { createMonitor, createSecretBox, type Email, type ExpiryJob } from '@forgepay/queue';
import { createSender, createWebhooks, type Send } from '@forgepay/webhooks';
import { prepareTestDatabase } from '@forgepay/db/testing';
import { Redis } from 'ioredis';
import supertest from 'supertest';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createToken, hashToken } from '../src/lib/crypto.ts';
import { createLogger } from '../src/lib/logger.ts';

export const ORIGIN = 'http://localhost:3000';
export const PASSWORD = 'correct horse battery';
const AUTH = '/api/internal/auth';

export async function createTestApp() {
  const databaseUrl = await prepareTestDatabase('api');
  const db = createDatabase(databaseUrl);
  // Redis database 15 is reserved for tests and emptied at the start.
  const redisUrl = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  redisUrl.pathname = '/15';
  const redis = new Redis(redisUrl.href, { maxRetriesPerRequest: 1 });
  await redis.flushdb();

  const emails: Email[] = [];
  const logLines: string[] = [];
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl.href,
    SMTP_URL: 'smtp://localhost:1025',
    WEB_ORIGIN: ORIGIN,
    APP_SECRET: createToken(),
  });
  const logger = createLogger('info', { write: (line: string) => void logLines.push(line) });
  const expiries: ExpiryJob[] = [];
  const producer = {
    sendEmail: async (email: Email) => void emails.push(email),
    scheduleExpiry: async (job: ExpiryJob) => void expiries.push(job),
  };
  const providers = createProviders(db, { timeoutMs: 0 });
  const engine = { db, providers, clock: () => new Date() };
  const webhooksWith = (send: Send) =>
    createWebhooks({
      engine,
      box: createSecretBox(config.APP_SECRET),
      allowPrivate: false,
      send,
      schedule: async () => {}, // tests call deliver() themselves
    });
  const webhooks = webhooksWith(createSender({ allowPrivate: false }));
  /** Webhooks that keep each request instead of sending it. */
  function catchWebhooks() {
    const requests: Parameters<Send>[0][] = [];
    const send: Send = async (request) => {
      requests.push(request);
      return { ok: true, responseStatus: 200, responseBody: null, errorMessage: null };
    };
    return { requests, webhooks: webhooksWith(send) };
  }
  const monitor = createMonitor(redis);
  const deps = { config, db, redis, engine, producer, webhooks, monitor, logger };
  const app = createApp(deps);

  let nextIp = 1;
  /** A separate visitor with their own cookies and IP address. */
  function visitor(ip = `203.0.113.${nextIp++}`) {
    const agent = supertest.agent(app).set({ Origin: ORIGIN, 'X-Forwarded-For': ip });
    let csrf = '';
    return {
      agent,
      post: (path: string, body: object = {}) =>
        agent
          .post(AUTH + path)
          .set('X-CSRF-Token', csrf)
          .send(body),
      get: (path: string) => agent.get(AUTH + path),
      delete: (path: string) => agent.delete(AUTH + path).set('X-CSRF-Token', csrf),
      csrf: () => csrf,
      async login(email: string, password = PASSWORD): Promise<CurrentUser> {
        await agent.post(`${AUTH}/login`).send({ email, password }).expect(200);
        const me = await agent.get(`${AUTH}/me`).expect(200);
        csrf = me.body.data.csrfToken;
        return me.body.data;
      },
    };
  }

  const tokenFor = (email: string, subject: RegExp) => {
    const message = emails.findLast((e) => e.to === email && subject.test(e.subject));
    const token = message?.text.match(/#token=([\w-]+)/)?.[1];
    if (!token) throw new Error(`No "${subject}" email with a token was sent to ${email}`);
    return token;
  };

  let counter = 0;
  /** Registers and verifies a new merchant owner through the real endpoints. */
  async function createOwner(businessName = 'Test Shop') {
    const email = `owner${++counter}@example.test`;
    const v = visitor();
    await v.post('/register', { name: 'Test Owner', businessName, email, password: PASSWORD });
    await v.post('/verify-email', { token: tokenFor(email, /verify/i) }).expect(200);
    const me = await v.login(email);
    return { ...v, email, userId: me.user.id, merchantId: me.merchants[0]!.id };
  }

  async function addMember(merchantId: string, role: MemberRole) {
    const person = await createOwner('Own Shop');
    await db.merchantMember.create({ data: { merchantId, userId: person.userId, role } });
    return person;
  }

  async function createAdmin() {
    const person = await createOwner('Admin Shop');
    const where = { id: person.userId };
    await db.user.update({ where, data: { platformRole: 'ADMIN' } });
    const send = (path: string, body: object = {}) =>
      person.agent.post(`/api/internal/admin${path}`).set('X-CSRF-Token', person.csrf()).send(body);
    const get = (path: string) => person.agent.get(`/api/internal/admin${path}`);
    return { ...person, get, send };
  }

  /** A merchant's server, holding a new secret key. */
  async function createApiClient(scopes: string[] = [...API_SCOPES]) {
    const merchant = await db.merchant.create({
      data: { id: newId('merchant'), name: 'API Shop' },
    });
    const secret = newApiSecret('test');
    const key = await db.apiKey.create({
      data: {
        id: newId('apiKey'),
        merchantId: merchant.id,
        mode: 'TEST',
        kind: 'SECRET',
        name: 'Test key',
        prefix: secret.slice(0, 15),
        keyHash: hashToken(secret),
        scopes,
        createdById: 'test',
      },
    });
    const Authorization = `Bearer ${secret}`;
    return {
      merchantId: merchant.id,
      keyId: key.id,
      secret,
      get: (path: string) => supertest(app).get(`/api/v1${path}`).set({ Authorization }),
      post: (path: string, body: object, idempotencyKey: string = createToken()) =>
        supertest(app)
          .post(`/api/v1${path}`)
          .set({ Authorization, 'Idempotency-Key': idempotencyKey })
          .send(body),
    };
  }

  return {
    ...deps,
    app,
    emails,
    expiries,
    logLines,
    visitor,
    tokenFor,
    createOwner,
    addMember,
    createApiClient,
    createAdmin,
    catchWebhooks,
    newId,
    async close() {
      await monitor.close();
      await db.$disconnect();
      redis.disconnect();
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;
