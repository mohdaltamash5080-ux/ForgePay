import { randomBytes } from 'node:crypto';
import supertest from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { createTestApp, type TestApp } from './helpers.ts';

// As measured on the live site: a visitor of the website passes Vercel,
// Cloudflare and Render, and a direct caller only the last two.
const SECRET = randomBytes(24).toString('hex');
let t: TestApp;
let app: ReturnType<typeof createApp>;
beforeAll(async () => {
  t = await createTestApp();
  const config = { ...t.config, TRUST_PROXY_HOPS: 4, PROXY_SECRET: SECRET };
  app = createApp({ ...t, config });
});
afterAll(() => t?.close());

const login = (prefix: string, forwarded: string) =>
  supertest(app)
    .post(`${prefix}/api/internal/auth/login`)
    .set({ Origin: t.config.WEB_ORIGIN, 'X-Forwarded-For': forwarded })
    .send({ email: 'nobody@example.test', password: 'wrong' });

async function addressSeen(prefix: string, forwarded: string) {
  await login(prefix, forwarded).expect(401);
  const log = await t.db.auditLog.findFirst({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  return log!.ipAddress;
}

it('finds the visitor behind the website, and a direct caller who lies', async () => {
  const website = '198.51.100.7, 65.2.188.80, 172.71.124.32, 10.24.196.205';
  expect(await addressSeen(`/via/${SECRET}`, website)).toBe('198.51.100.7');
  const liar = '1.2.3.4, 203.0.113.9, 172.71.124.32, 10.24.196.205';
  expect(await addressSeen('', liar)).toBe('203.0.113.9');
});

it('stops a direct caller who invents a new address each time', async () => {
  const results = [];
  for (let i = 0; i < 10; i++) {
    const invented = `9.9.9.${i}, 203.0.113.50, 172.71.124.32, 10.24.196.205`;
    results.push((await login('', invented)).status);
  }
  expect(results.slice(0, 8)).toEqual(Array(8).fill(401));
  expect(results.slice(8)).toEqual([429, 429]);
});

it('refuses a wrong secret and never writes the right one to the log', async () => {
  const wrong = randomBytes(24).toString('hex');
  await supertest(app).get(`/via/${wrong}/api/v1/openapi.json`).expect(404);
  await supertest(app).get(`/via/${SECRET}/api/v1/openapi.json`).expect(200);
  await supertest(app).get(`/via/${SECRET}/nothing?x=1`).expect(404);
  expect(t.logLines.join('')).toContain('/api/v1/openapi.json');
  expect(t.logLines.join('')).not.toContain(SECRET);
});
