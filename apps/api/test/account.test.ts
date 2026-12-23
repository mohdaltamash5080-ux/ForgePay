import { hashPassword, newId } from '@forgepay/db';
import supertest from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { findTotpStep, toBase32, totpCode, totpStep } from '../src/lib/totp.ts';
import { createTestApp, ORIGIN, PASSWORD, type TestApp } from './helpers.ts';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t?.close());

const NEW_PASSWORD = 'another long passphrase';

describe('authenticator codes', () => {
  const secret = toBase32(Buffer.from('12345678901234567890'));

  // The examples published in RFC 6238, appendix B (its last six digits).
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('at second %i gives %s', (seconds, code) => {
    expect(totpCode(secret, totpStep(new Date(seconds * 1000)))).toBe(code);
  });

  it('allows for a clock that is half a minute off, but not more', () => {
    const now = new Date(1_800_000_000_000);
    const step = totpStep(now);
    for (const offset of [-1, 0, 1]) {
      expect(findTotpStep(secret, totpCode(secret, step + offset), now)).toBe(step + offset);
    }
    expect(findTotpStep(secret, totpCode(secret, step + 3), now)).toBeNull();
  });
});

describe('changing the password while logged in', () => {
  it('needs the current one, ends other sessions and cancels reset links', async () => {
    const owner = await t.createOwner();
    const phone = t.visitor();
    await phone.login(owner.email);
    await t.visitor().post('/forgot-password', { email: owner.email }).expect(202);
    const token = t.tokenFor(owner.email, /reset/i);

    const wrong = await owner.post('/change-password', {
      currentPassword: 'not my password',
      newPassword: NEW_PASSWORD,
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.fields).toHaveProperty('currentPassword');
    await owner
      .post('/change-password', { currentPassword: PASSWORD, newPassword: 'short' })
      .expect(400);

    await owner
      .post('/change-password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
      .expect(204);
    await owner.get('/me').expect(200);
    await phone.get('/me').expect(401);
    await t.visitor().post('/reset-password', { token, password: PASSWORD }).expect(400);
    await t.visitor().post('/login', { email: owner.email, password: PASSWORD }).expect(401);
    await t.visitor().login(owner.email, NEW_PASSWORD);
    expect(t.emails.at(-1)).toMatchObject({ to: owner.email, subject: /login was changed/ });
  });

  it('stops guessing the current password', async () => {
    const owner = await t.createOwner();
    const body = { currentPassword: 'a wrong guess', newPassword: NEW_PASSWORD };
    for (let i = 0; i < 10; i++) await owner.post('/change-password', body).expect(400);
    await owner.post('/change-password', body).expect(429);
  });
});

describe('two-step login', () => {
  /** An account with two-step login on. codeAt(1) is the next half-minute's code. */
  async function protectedOwner() {
    const owner = await t.createOwner();
    const made = await owner.post('/two-factor/setup', { password: PASSWORD }).expect(201);
    const { secret, uri } = made.body.data as { secret: string; uri: string };
    const codeAt = (offset: number) => totpCode(secret, totpStep(new Date()) + offset);
    return { owner, secret, uri, codeAt };
  }

  it('is set up with the password and a first code, then asked for at login', async () => {
    const { owner, secret, uri, codeAt } = await protectedOwner();
    expect(uri).toContain(`secret=${secret}`);

    // Not in use yet: a half-finished setup must not lock anyone out.
    await t.visitor().login(owner.email);
    const wrong = codeAt(0) === '000000' ? '000001' : '000000';
    await owner.post('/two-factor/enable', { code: wrong }).expect(401);
    const on = await owner.post('/two-factor/enable', { code: codeAt(0) }).expect(200);
    expect(on.body.data.recoveryCodes).toHaveLength(10);
    const me = await owner.get('/me');
    expect(me.body.data.user.twoFactorEnabled).toBe(true);

    const v = t.visitor();
    const login = (code?: string) =>
      v.post('/login', { email: owner.email, password: PASSWORD, ...(code && { code }) });
    const asked = await login();
    expect(asked.status).toBe(401);
    expect(asked.body.error.code).toBe('TWO_FACTOR_REQUIRED');
    expect(asked.headers['set-cookie']).toBeUndefined();
    expect((await login(wrong)).body.error.code).toBe('INVALID_TWO_FACTOR_CODE');
    await login(codeAt(1)).expect(200);
    // Someone who watched that code being typed cannot use it again.
    await t
      .visitor()
      .post('/login', { email: owner.email, password: PASSWORD, code: codeAt(1) })
      .expect(401);
  });

  it('does not tell a stranger without the password that it is on', async () => {
    const { owner, codeAt } = await protectedOwner();
    await owner.post('/two-factor/enable', { code: codeAt(0) }).expect(200);
    const answer = await t.visitor().post('/login', { email: owner.email, password: 'a guess' });
    expect(answer.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('accepts each recovery code once, even twice at the same moment', async () => {
    const { owner, codeAt } = await protectedOwner();
    const on = await owner.post('/two-factor/enable', { code: codeAt(0) }).expect(200);
    const code = on.body.data.recoveryCodes[0].toLowerCase().replaceAll('-', ' ');
    const body = { email: owner.email, password: PASSWORD, code };
    const answers = await Promise.all([1, 2, 3].map(() => t.visitor().post('/login', body)));
    expect(answers.map((a) => a.status).toSorted()).toEqual([200, 401, 401]);
  });

  it('can be switched off only with the password and a code', async () => {
    const { owner, codeAt } = await protectedOwner();
    const on = await owner.post('/two-factor/enable', { code: codeAt(0) }).expect(200);
    const code = on.body.data.recoveryCodes[0];
    await owner.post('/two-factor/disable', { password: 'a wrong one', code }).expect(400);
    await owner.post('/two-factor/disable', { password: PASSWORD, code: '000000' }).expect(401);
    await owner.post('/two-factor/setup', { password: PASSWORD }).expect(403);
    await owner.post('/two-factor/disable', { password: PASSWORD, code }).expect(204);
    await t.visitor().login(owner.email);
  });

  it('limits how many codes someone who knows the password can try', async () => {
    const { owner, codeAt } = await protectedOwner();
    await owner.post('/two-factor/enable', { code: codeAt(0) }).expect(200);
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      const body = { email: owner.email, password: PASSWORD, code: 'AAAA-AAAA' };
      statuses.push((await t.visitor().post('/login', body)).status); // a new address each time
    }
    expect(statuses.at(0)).toBe(401);
    expect(statuses.at(-1)).toBe(429);
  });

  it('keeps the secret encrypted and the recovery codes hashed', async () => {
    const { owner, secret, codeAt } = await protectedOwner();
    const on = await owner.post('/two-factor/enable', { code: codeAt(0) }).expect(200);
    const stored = JSON.stringify(
      await t.db.user.findUniqueOrThrow({ where: { id: owner.userId } }),
    );
    expect(stored).not.toContain(secret);
    expect(stored).not.toContain(on.body.data.recoveryCodes[0].replaceAll('-', ''));
    expect(t.logLines.join('')).not.toContain(secret);
  });
});

describe('the shared demo account', () => {
  const appWith = (demo: boolean) => createApp({ ...t, config: { ...t.config, DEMO_LOGIN: demo } });
  let nextIp = 1;
  const visit = (demo: boolean) =>
    supertest
      .agent(appWith(demo))
      .set({ Origin: ORIGIN, 'X-Forwarded-For': `192.0.2.${nextIp++}` });
  const auth = '/api/internal/auth';

  beforeAll(async () => {
    await t.db.user.create({
      data: {
        id: newId('user'),
        email: 'owner@chaikart.test',
        name: 'Omar Owner',
        passwordHash: await hashPassword(PASSWORD),
        emailVerifiedAt: new Date(),
        shared: true,
      },
    });
  });

  it('opens with one click, but only where the setting is on', async () => {
    const closed = visit(false);
    expect((await closed.get(`${auth}/options`)).body.data.demo).toBe(false);
    await closed.post(`${auth}/demo`).expect(404);

    const open = visit(true);
    expect((await open.get(`${auth}/options`)).body.data.demo).toBe(true);
    await open.post(`${auth}/demo`).expect(204);
    const me = await open.get(`${auth}/me`).expect(200);
    expect(me.body.data.user).toMatchObject({ email: 'owner@chaikart.test', shared: true });
  });

  it('never opens an account that is not marked as shared', async () => {
    const where = { email: 'owner@chaikart.test' };
    await t.db.user.update({ where, data: { shared: false } });
    await visit(true).post(`${auth}/demo`).expect(404);
    await t.db.user.update({ where, data: { shared: true } });
    await expect(t.db.user.update({ where, data: { platformRole: 'ADMIN' } })).rejects.toThrow(
      /users_shared_is_not_admin/,
    );
  });

  it('does not let one visitor lock out or see the others', async () => {
    const [first, second] = [visit(true), visit(true)];
    await first.post(`${auth}/demo`).expect(204);
    await second.post(`${auth}/demo`).expect(204);
    const csrf = (await first.get(`${auth}/me`)).body.data.csrfToken;
    const send = (path: string, body: object = {}) =>
      first
        .post(auth + path)
        .set('X-CSRF-Token', csrf)
        .send(body);

    await send('/change-password', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    }).expect(403);
    await send('/two-factor/setup', { password: PASSWORD }).expect(403);
    await send('/sessions/revoke-others').expect(403);
    const sessions = await first.get(`${auth}/sessions`);
    expect(sessions.body.data).toHaveLength(1);
    const theirs = (await second.get(`${auth}/sessions`)).body.data[0].id;
    await first.delete(`${auth}/sessions/${theirs}`).set('X-CSRF-Token', csrf).expect(404);
    await second.get(`${auth}/me`).expect(200);
  });
});
