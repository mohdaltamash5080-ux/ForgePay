import { Redis } from 'ioredis';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { LIMITS } from '../src/modules/auth/routes.ts';
import { createTestApp, ORIGIN, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

const registration = (email: string) => ({
  name: 'Ravi',
  businessName: 'Ravi Stores',
  email,
  password: PASSWORD,
});

describe('registration and email verification', () => {
  it('goes from sign-up to a working login', async () => {
    const v = t.visitor();
    await v.post('/register', registration('Ravi@Example.test')).expect(202);

    const early = await v.post('/login', { email: 'ravi@example.test', password: PASSWORD });
    expect(early.status).toBe(403);
    expect(early.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const token = t.tokenFor('ravi@example.test', /verify/i);
    await v.post('/verify-email', { token }).expect(200);
    const me = await v.login('ravi@example.test');
    expect(me.user).toMatchObject({ email: 'ravi@example.test', platformRole: 'USER' });
    expect(me.merchants).toMatchObject([{ name: 'Ravi Stores', role: 'OWNER' }]);
  });

  it('closes sign-up and reset, but not login, when there is no email service', async () => {
    const owner = await t.createOwner();
    const app = createApp({ ...t, config: { ...t.config, SMTP_URL: undefined } });
    const post = (path: string, body: object) =>
      supertest(app)
        .post(`/api/internal/auth${path}`)
        .set({ Origin: ORIGIN, 'X-Forwarded-For': '198.51.100.9' })
        .send(body);
    const closed = await post('/register', registration('closed@example.test'));
    expect(closed.status).toBe(503);
    expect(closed.body.error.code).toBe('EMAIL_UNAVAILABLE');
    await post('/forgot-password', { email: owner.email }).expect(503);
    await post('/login', { email: owner.email, password: PASSWORD }).expect(200);
  });

  it('ignores an attempt to register as an administrator', async () => {
    const body = { ...registration('sneaky@example.test'), platformRole: 'ADMIN' };
    await t.visitor().post('/register', body).expect(202);
    const user = await t.db.user.findUniqueOrThrow({ where: { email: 'sneaky@example.test' } });
    expect(user.platformRole).toBe('USER');
  });

  it('does not reveal that an email address is taken', async () => {
    const owner = await t.createOwner();
    const fresh = await t.visitor().post('/register', registration('fresh@example.test'));
    const taken = await t.visitor().post('/register', registration(owner.email));
    expect(taken.status).toBe(fresh.status);
    expect(taken.body).toEqual(fresh.body);
    expect(t.emails.findLast((e) => e.to === owner.email)?.subject).toMatch(/already have/);
  });

  it('creates one account when the same sign-up arrives five times at once', async () => {
    const email = 'race@example.test';
    const results = await Promise.all(
      Array.from({ length: 5 }, () => t.visitor().post('/register', registration(email))),
    );
    expect(results.map((r) => r.status)).toEqual([202, 202, 202, 202, 202]);
    expect(await t.db.user.count({ where: { email } })).toBe(1);
    expect(await t.db.merchantMember.count({ where: { user: { email } } })).toBe(1);
  });

  it('accepts a verification link once, even when opened twice at the same moment', async () => {
    const email = 'twice@example.test';
    await t.visitor().post('/register', registration(email));
    const token = t.tokenFor(email, /verify/i);
    const results = await Promise.all([
      t.visitor().post('/verify-email', { token }),
      t.visitor().post('/verify-email', { token }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  it('rejects expired links and cancels old links when a new one is sent', async () => {
    const email = 'late@example.test';
    await t.visitor().post('/register', registration(email));
    const first = t.tokenFor(email, /verify/i);
    await t.visitor().post('/resend-verification', { email }).expect(202);
    const second = t.tokenFor(email, /verify/i);
    expect(second).not.toBe(first);
    await t.visitor().post('/verify-email', { token: first }).expect(400);
    await t.db.verificationToken.updateMany({
      where: { user: { email } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await t.visitor().post('/verify-email', { token: second });
    expect(expired.body.error.code).toBe('INVALID_TOKEN');
  });

  it('explains which fields are wrong', async () => {
    const res = await t
      .visitor()
      .post('/register', { name: '', businessName: 'x', email: 'nope', password: 'short' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'name', 'password']);
  });
});

describe('login and sessions', () => {
  it('gives the same answer for a wrong password and an unknown account', async () => {
    const owner = await t.createOwner();
    const wrong = await t.visitor().post('/login', { email: owner.email, password: 'nope' });
    const unknown = await t.visitor().post('/login', { email: 'who@example.test', password: 'no' });
    for (const res of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(res.headers['set-cookie']).toBeUndefined();
      delete res.body.error.requestId;
    }
    expect(wrong.body).toEqual(unknown.body);
  });

  it('sets a cookie that scripts and other sites cannot use', async () => {
    const owner = await t.createOwner();
    const login = await t.visitor().post('/login', { email: owner.email, password: PASSWORD });
    expect(login.headers['set-cookie']?.[0]).toMatch(/HttpOnly/);
    expect(login.headers['set-cookie']?.[0]).toMatch(/SameSite=Lax/);
  });

  it('uses a Secure, host-locked cookie in production', async () => {
    const owner = await t.createOwner();
    const app = createApp({ ...t, config: { ...t.config, NODE_ENV: 'production' } });
    const res = await supertest(app)
      .post('/api/internal/auth/login')
      .set({ Origin: ORIGIN, 'X-Forwarded-For': '198.51.100.7' })
      .send({ email: owner.email, password: PASSWORD });
    expect(res.headers['set-cookie']?.[0]).toMatch(/^__Host-forgepay_session=.*Secure/);
  });

  it('stores no usable password or token', async () => {
    const owner = await t.createOwner();
    const login = await t.visitor().post('/login', { email: owner.email, password: PASSWORD });
    const cookie = login.headers['set-cookie']![0]!.match(/forgepay_session=([^;]+)/)![1]!;
    const user = await t.db.user.findUniqueOrThrow({
      where: { id: owner.userId },
      include: { sessions: true, tokens: true },
    });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    const stored = JSON.stringify(user);
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain(cookie);
    expect(stored).not.toContain(t.tokenFor(owner.email, /verify/i));
  });

  it('ends the session on logout, even if the cookie was copied', async () => {
    const owner = await t.createOwner();
    const login = await t.visitor().post('/login', { email: owner.email, password: PASSWORD });
    const copied = login.headers['set-cookie']![0]!.split(';')[0]!;
    const withCopy = () =>
      supertest(t.app).get('/api/internal/auth/me').set({ Origin: ORIGIN, Cookie: copied });
    const me = await withCopy().expect(200);
    await supertest(t.app)
      .post('/api/internal/auth/logout')
      .set({ Origin: ORIGIN, Cookie: copied, 'X-CSRF-Token': me.body.data.csrfToken })
      .expect(204);
    await withCopy().expect(401);
  });

  it('lists devices and logs out another one', async () => {
    const laptop = await t.createOwner();
    const phone = t.visitor();
    await phone.login(laptop.email);
    const list = await laptop.get('/sessions').expect(200);
    expect(list.body.data).toHaveLength(2);
    const other = list.body.data.find((s: { current: boolean }) => !s.current);
    await laptop.delete(`/sessions/${other.id}`).expect(204);
    await phone.get('/me').expect(401);
    await laptop.get('/me').expect(200);
  });

  it("cannot end someone else's session", async () => {
    const victim = await t.createOwner();
    const attacker = await t.createOwner();
    const list = await victim.get('/sessions');
    await attacker.delete(`/sessions/${list.body.data[0].id}`).expect(404);
    await victim.get('/me').expect(200);
  });

  it('logs out every other device at once', async () => {
    const laptop = await t.createOwner();
    const phone = t.visitor();
    await phone.login(laptop.email);
    const res = await laptop.post('/sessions/revoke-others').expect(200);
    expect(res.body.data.revoked).toBe(1);
    await phone.get('/me').expect(401);
    await laptop.get('/me').expect(200);
  });

  it('refuses an expired session', async () => {
    const owner = await t.createOwner();
    await t.db.session.updateMany({
      where: { userId: owner.userId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await owner.get('/me').expect(401);
  });
});

describe('password reset', () => {
  it('changes the password, logs out every device and works once', async () => {
    const owner = await t.createOwner();
    await t.visitor().post('/forgot-password', { email: owner.email }).expect(202);
    const token = t.tokenFor(owner.email, /reset/i);
    const password = 'a brand new passphrase';
    await t.visitor().post('/reset-password', { token, password }).expect(200);

    await owner.get('/me').expect(401);
    await t.visitor().post('/login', { email: owner.email, password: PASSWORD }).expect(401);
    await t.visitor().login(owner.email, password);
    await t.visitor().post('/reset-password', { token, password }).expect(400);
  });

  it('does not reveal whether an account exists', async () => {
    const owner = await t.createOwner();
    const known = await t.visitor().post('/forgot-password', { email: owner.email });
    const unknown = await t.visitor().post('/forgot-password', { email: 'none@example.test' });
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(t.emails.some((e) => e.to === 'none@example.test')).toBe(false);
  });

  it('does not accept a verification token as a reset token', async () => {
    const email = 'mixup@example.test';
    await t.visitor().post('/register', registration(email));
    const token = t.tokenFor(email, /verify/i);
    await t.visitor().post('/reset-password', { token, password: PASSWORD }).expect(400);
  });
});

describe('protection against other websites', () => {
  it('refuses changes from another origin or with no origin', async () => {
    const owner = await t.createOwner();
    const body = { email: owner.email, password: PASSWORD };
    const login = () => supertest(t.app).post('/api/internal/auth/login');
    const foreign = await login().set('Origin', 'https://evil.example').send(body);
    expect(foreign.status).toBe(403);
    expect(foreign.body.error.code).toBe('INVALID_ORIGIN');
    expect((await login().send(body)).status).toBe(403);
  });

  it("refuses changes without the session's own CSRF token", async () => {
    const owner = await t.createOwner();
    const other = await t.createOwner();
    const logout = (csrf?: string) => {
      const request = owner.agent.post('/api/internal/auth/logout');
      return csrf ? request.set('X-CSRF-Token', csrf) : request;
    };
    expect((await logout()).body.error.code).toBe('INVALID_CSRF_TOKEN');
    expect((await logout(other.csrf())).body.error.code).toBe('INVALID_CSRF_TOKEN');
    await owner.get('/me').expect(200);
  });
});

describe('rate limits', () => {
  it('slows down password guessing, then recovers for other visitors', async () => {
    const owner = await t.createOwner();
    const attacker = t.visitor('192.0.2.50');
    const guess = () => attacker.post('/login', { email: owner.email, password: 'guess' });
    for (let i = 0; i < LIMITS.loginPerIpAndEmail.max; i++) await guess().expect(401);
    const blocked = await guess();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // The right password is refused too, so a correct guess gives nothing away.
    await attacker.post('/login', { email: owner.email, password: PASSWORD }).expect(429);
    await t.visitor().login(owner.email);
  });

  it('counts simultaneous guesses exactly', async () => {
    const owner = await t.createOwner();
    const attacker = t.visitor('192.0.2.51');
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        attacker.post('/login', { email: owner.email, password: 'guess' }),
      ),
    );
    expect(results.filter((r) => r.status === 401)).toHaveLength(LIMITS.loginPerIpAndEmail.max);
  });

  it('limits emails to one address', async () => {
    const owner = await t.createOwner();
    const ask = () => t.visitor().post('/forgot-password', { email: owner.email });
    for (let i = 0; i < LIMITS.emailPerAddress.max; i++) await ask().expect(202);
    await ask().expect(429);
  });

  it('refuses logins when Redis is down instead of allowing unlimited guesses', async () => {
    const redis = new Redis('redis://localhost:1', {
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
    });
    redis.on('error', () => {});
    const app = createApp({ ...t, redis });
    const res = await supertest(app)
      .post('/api/internal/auth/login')
      .set('Origin', ORIGIN)
      .send({ email: 'a@example.test', password: 'x' });
    expect(res.status).toBe(503);
    await supertest(app).get('/health/ready').expect(503);
  });
});

describe('merchant isolation and roles', () => {
  const url = (id: string) => `/api/internal/merchants/${id}`;

  it("hides another merchant's account completely", async () => {
    const a = await t.createOwner('Shop A');
    const b = await t.createOwner('Shop B');
    await a.agent.get(url(a.merchantId)).expect(200);
    const real = await b.agent.get(url(a.merchantId));
    const invented = await b.agent.get(url('mer_doesnotexist'));
    expect(real.status).toBe(404);
    expect(real.body.error.message).toBe(invented.body.error.message);
    await b.agent
      .patch(url(a.merchantId))
      .set('X-CSRF-Token', b.csrf())
      .send({ name: 'Hacked' })
      .expect(404);
    const row = await t.db.merchant.findUniqueOrThrow({ where: { id: a.merchantId } });
    expect(row.name).toBe('Shop A');
  });

  it('lets owners rename the business and members only view it', async () => {
    const owner = await t.createOwner('Before');
    const member = await t.addMember(owner.merchantId, 'MEMBER');
    const rename = (who: typeof owner, body: object) =>
      who.agent.patch(url(owner.merchantId)).set('X-CSRF-Token', who.csrf()).send(body);
    await member.agent.get(url(owner.merchantId)).expect(200);
    await rename(member, { name: 'Mine' }).expect(403);
    await rename(owner, { name: 'After' }).expect(200);
    await rename(owner, { name: 'After', status: 'ACTIVE' }).expect(400);
    const log = await t.db.auditLog.findFirst({
      where: { merchantId: owner.merchantId, action: 'merchant.updated' },
    });
    expect(log).toMatchObject({ actorId: owner.userId, metadata: { to: { name: 'After' } } });
  });

  it('blocks changes while a merchant is suspended', async () => {
    const owner = await t.createOwner();
    await t.db.merchant.update({
      where: { id: owner.merchantId },
      data: { status: 'SUSPENDED' },
    });
    await owner.agent.get(url(owner.merchantId)).expect(200);
    const res = await owner.agent
      .patch(url(owner.merchantId))
      .set('X-CSRF-Token', owner.csrf())
      .send({ name: 'New' });
    expect(res.body.error.code).toBe('MERCHANT_SUSPENDED');
  });

  it('shows admin routes to administrators only', async () => {
    const person = await t.createOwner();
    const list = (query = '') => person.agent.get(`/api/internal/admin/merchants${query}`);
    await supertest(t.app).get('/api/internal/admin/merchants').expect(401);
    await list().expect(404);
    await t.db.user.update({ where: { id: person.userId }, data: { platformRole: 'ADMIN' } });

    const total = await t.db.merchant.count();
    const seen = new Set<string>();
    let cursor: string | null = '';
    while (cursor !== null) {
      const page: supertest.Response = await list(
        `?limit=4${cursor && `&cursor=${cursor}`}`,
      ).expect(200);
      for (const merchant of page.body.data.items) seen.add(merchant.id);
      cursor = page.body.data.nextCursor;
    }
    expect(seen.size).toBe(total);
  });
});

describe('service basics', () => {
  it('reports health and sends security headers', async () => {
    const res = await supertest(t.app).get('/health/ready').expect(200);
    expect(res.body.data).toEqual({ status: 'ok', database: true, redis: true });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('answers bad JSON and unknown addresses in the standard error format', async () => {
    const bad = await supertest(t.app)
      .post('/api/internal/auth/login')
      .set({ Origin: ORIGIN, 'Content-Type': 'application/json' })
      .send('{oops');
    expect(bad.status).toBe(400);
    const missing = await supertest(t.app).get('/nothing-here');
    expect(missing.body.error).toMatchObject({ code: 'NOT_FOUND', requestId: expect.any(String) });
  });

  it('keeps passwords, cookies and tokens out of the logs', () => {
    const logs = t.logLines.join('');
    expect(logs).toContain('request completed');
    expect(logs).toContain('[redacted]');
    expect(logs).not.toContain(PASSWORD);
    expect(logs).not.toMatch(/forgepay_session=[\w-]/);
  });
});
