import {
  changePasswordInput,
  confirmPasswordInput,
  emailInput,
  loginInput,
  registerInput,
  resetPasswordInput,
  twoFactorCodeInput,
  twoFactorOffInput,
  verifyEmailInput,
  type CurrentUser,
  type LoginOptions,
  type SessionSummary,
} from '@forgepay/contracts';
import { Router, type Request, type RequestHandler } from 'express';
import type { Deps } from '../../deps.ts';
import { createCsrfToken } from '../../lib/crypto.ts';
import { ApiError } from '../../lib/errors.ts';
import { enforceRateLimit, type RateLimit } from '../../lib/rate-limit.ts';
import {
  clearSessionCookie,
  getAuth,
  requireSession,
  setSessionCookie,
} from '../../middleware/session.ts';
import { createAuthService } from './service.ts';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

export const LIMITS = {
  registerPerIp: { name: 'register-ip', max: 10, windowSeconds: HOUR },
  loginPerIp: { name: 'login-ip', max: 30, windowSeconds: 15 * MINUTE },
  loginPerIpAndEmail: { name: 'login-ip-email', max: 8, windowSeconds: 15 * MINUTE },
  // Higher, so a stranger cannot easily lock someone out of their account.
  loginPerEmail: { name: 'login-email', max: 50, windowSeconds: HOUR },
  emailPerIp: { name: 'email-ip', max: 10, windowSeconds: HOUR },
  emailPerAddress: { name: 'email-address', max: 3, windowSeconds: HOUR },
  // A code has six digits, so whoever knows the password must not try many.
  codePerUser: { name: 'code-user', max: 10, windowSeconds: HOUR },
  passwordPerUser: { name: 'password-user', max: 10, windowSeconds: 15 * MINUTE },
  demoPerIp: { name: 'demo-ip', max: 10, windowSeconds: HOUR },
  tokenPerIp: { name: 'token-ip', max: 20, windowSeconds: 15 * MINUTE },
} satisfies Record<string, RateLimit>;

export function authRoutes(deps: Deps): Router {
  const { db, config } = deps;
  const service = createAuthService(deps, (userId) => limit(LIMITS.codePerUser, userId));
  const router = Router();
  const session = requireSession(deps);

  const ip = (req: Request) => req.ip ?? 'unknown';
  const limit = (rule: RateLimit, subject: string) => enforceRateLimit(deps, rule, subject);

  /** Without email nobody could verify an address, so say so instead of pretending. */
  const needsEmail: RequestHandler = (_req, _res, next) => {
    if (!config.SMTP_URL) {
      throw new ApiError(
        'EMAIL_UNAVAILABLE',
        'New accounts and password resets are closed on this demo. Please use a demo account.',
      );
    }
    next();
  };

  /** Whoever changes how a shared account logs in would lock out everyone else. */
  const ownAccount: RequestHandler = (req, _res, next) => {
    if (getAuth(req).user.shared) {
      throw new ApiError('FORBIDDEN', 'Many visitors share this demo account, so this is off.');
    }
    next();
  };

  router.get('/options', (_req, res) => {
    const data: LoginOptions = {
      signUp: Boolean(config.SMTP_URL),
      demo: config.DEMO_LOGIN,
      storeUrl: config.STORE_URL ?? null,
    };
    res.json({ data });
  });

  router.post('/demo', async (req, res) => {
    await limit(LIMITS.demoPerIp, ip(req));
    setSessionCookie(res, config, await service.startDemo(req));
    res.status(204).end();
  });

  router.post('/register', needsEmail, async (req, res) => {
    await limit(LIMITS.registerPerIp, ip(req));
    await service.register(req, registerInput.parse(req.body));
    res.status(202).json({ data: { message: 'Check your inbox to verify your email address.' } });
  });

  router.post('/verify-email', async (req, res) => {
    await limit(LIMITS.tokenPerIp, ip(req));
    await service.verifyEmail(req, verifyEmailInput.parse(req.body).token);
    res.json({ data: { message: 'Your email address is verified.' } });
  });

  router.post('/resend-verification', needsEmail, async (req, res) => {
    const { email } = emailInput.parse(req.body);
    await limit(LIMITS.emailPerIp, ip(req));
    await limit(LIMITS.emailPerAddress, `verify:${email}`);
    await service.resendVerification(email);
    res.status(202).json({
      data: { message: 'If that address needs verifying, a new link is on its way.' },
    });
  });

  router.post('/login', async (req, res) => {
    const input = loginInput.parse(req.body);
    await limit(LIMITS.loginPerIp, ip(req));
    await limit(LIMITS.loginPerIpAndEmail, `${ip(req)}|${input.email}`);
    await limit(LIMITS.loginPerEmail, input.email);
    const { user, token } = await service.login(req, input);
    setSessionCookie(res, config, token);
    res.json({ data: { user: { id: user.id, name: user.name, email: user.email } } });
  });

  router.post('/forgot-password', needsEmail, async (req, res) => {
    const { email } = emailInput.parse(req.body);
    await limit(LIMITS.emailPerIp, ip(req));
    await limit(LIMITS.emailPerAddress, `reset:${email}`);
    await service.forgotPassword(req, email);
    res.status(202).json({
      data: { message: 'If that address has an account, a reset link is on its way.' },
    });
  });

  router.post('/reset-password', async (req, res) => {
    await limit(LIMITS.tokenPerIp, ip(req));
    await service.resetPassword(req, resetPasswordInput.parse(req.body));
    res.json({ data: { message: 'Your password is changed. Please log in.' } });
  });

  router.get('/me', session, async (req, res) => {
    const { user, session: current } = getAuth(req);
    const memberships = await db.merchantMember.findMany({
      where: { userId: user.id },
      include: { merchant: true },
      orderBy: { createdAt: 'asc' },
    });
    const data: CurrentUser = {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        platformRole: user.platformRole,
        shared: user.shared,
        twoFactorEnabled: user.totpEnabledAt !== null,
      },
      merchants: memberships.map(({ merchant, role }) => ({
        id: merchant.id,
        name: merchant.name,
        status: merchant.status,
        suspensionReason: merchant.suspensionReason,
        defaultCurrency: merchant.defaultCurrency,
        role,
      })),
      csrfToken: createCsrfToken(config.APP_SECRET, current.id),
    };
    res.json({ data });
  });

  router.post('/change-password', session, ownAccount, async (req, res) => {
    const { user, session: current } = getAuth(req);
    const input = changePasswordInput.parse(req.body);
    await limit(LIMITS.passwordPerUser, user.id);
    await service.changePassword(req, user, current.id, input);
    res.status(204).end();
  });

  router.post('/two-factor/setup', session, ownAccount, async (req, res) => {
    const { user } = getAuth(req);
    const { password } = confirmPasswordInput.parse(req.body);
    await limit(LIMITS.passwordPerUser, user.id);
    await service.confirmPassword(user, password);
    res.status(201).json({ data: await service.twoFactor.setUp(user) });
  });

  router.post('/two-factor/enable', session, ownAccount, async (req, res) => {
    const { user } = getAuth(req);
    const { code } = twoFactorCodeInput.parse(req.body);
    await limit(LIMITS.codePerUser, user.id);
    const data = await service.twoFactor.turnOn(req, user, code);
    service.warnOwner(user, 'Two-step login was switched on.');
    res.json({ data });
  });

  router.post('/two-factor/disable', session, ownAccount, async (req, res) => {
    const { user } = getAuth(req);
    const { password, code } = twoFactorOffInput.parse(req.body);
    await limit(LIMITS.passwordPerUser, user.id);
    await limit(LIMITS.codePerUser, user.id);
    await service.confirmPassword(user, password);
    await service.twoFactor.turnOff(req, user, code);
    service.warnOwner(user, 'Two-step login was switched off.');
    res.status(204).end();
  });

  router.post('/logout', session, async (req, res) => {
    const { user, session: current } = getAuth(req);
    await service.revokeSessions(req, user.id, { only: current.id });
    clearSessionCookie(res, config);
    res.status(204).end();
  });

  router.get('/sessions', session, async (req, res) => {
    const { user, session: current } = getAuth(req);
    const sessions = await db.session.findMany({
      where: {
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        // Visitors who share an account must not see each other's addresses.
        ...(user.shared && { id: current.id }),
      },
      orderBy: { lastSeenAt: 'desc' },
      take: 100,
    });
    const data: SessionSummary[] = sessions.map((s) => ({
      id: s.id,
      current: s.id === current.id,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      createdAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
    }));
    res.json({ data });
  });

  router.post('/sessions/revoke-others', session, ownAccount, async (req, res) => {
    const { user, session: current } = getAuth(req);
    const revoked = await service.revokeSessions(req, user.id, { except: current.id });
    res.json({ data: { revoked } });
  });

  router.delete('/sessions/:sessionId', session, async (req, res) => {
    const { user, session: current } = getAuth(req);
    const id = String(req.params.sessionId);
    if (user.shared && id !== current.id) throw new ApiError('NOT_FOUND', 'Session not found.');
    const revoked = await service.revokeSessions(req, user.id, { only: id });
    if (revoked === 0) throw new ApiError('NOT_FOUND', 'Session not found.');
    if (id === current.id) clearSessionCookie(res, config);
    res.status(204).end();
  });

  return router;
}
