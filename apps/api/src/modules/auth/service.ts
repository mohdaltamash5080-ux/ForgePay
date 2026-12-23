import type {
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from '@forgepay/contracts';
import {
  hashPassword,
  newId,
  Prisma,
  verifyPassword,
  type TokenPurpose,
  type User,
} from '@forgepay/db';
import type { Email } from '@forgepay/queue';
import type { Request } from 'express';
import type { Deps } from '../../deps.ts';
import { writeAudit } from '../../lib/audit.ts';
import { createToken, hashToken } from '../../lib/crypto.ts';
import { ApiError } from '../../lib/errors.ts';
import { sessionExpiry } from '../../middleware/session.ts';
import {
  accountExistsEmail,
  passwordChangedEmail,
  passwordResetEmail,
  securityChangedEmail,
  verificationEmail,
} from './emails.ts';
import { createTwoFactor } from './two-factor.ts';

const TOKEN_LIFETIME: Record<TokenPurpose, number> = {
  VERIFY_EMAIL: 24 * 3_600_000,
  RESET_PASSWORD: 30 * 60_000,
};

type Tx = Prisma.TransactionClient;

/** The account that opens with one click where DEMO_LOGIN is on. */
const DEMO_EMAIL = 'owner@chaikart.test';

export function createAuthService(deps: Deps, limitCodes: (userId: string) => Promise<void>) {
  const { db, config, producer, logger } = deps;
  const twoFactor = createTwoFactor(deps);

  // Used when the account does not exist, so that a login attempt takes the
  // same time either way and cannot be used to discover accounts.
  const decoyHash = hashPassword(createToken());

  /**
   * Queues the email for the worker without waiting. Waiting would make "account exists" answers slower
   * than "no account" answers, which would give the same thing away.
   */
  function sendEmail(email: Email) {
    producer.sendEmail(email).catch((err: unknown) => {
      logger.error({ err, subject: email.subject }, 'Email could not be queued');
    });
  }

  /** Creates a single-use token and cancels earlier ones for the same purpose. */
  async function issueToken(tx: Tx, userId: string, purpose: TokenPurpose): Promise<string> {
    const token = createToken();
    const now = new Date();
    await tx.verificationToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: now },
    });
    await tx.verificationToken.create({
      data: {
        id: newId('verificationToken'),
        userId,
        purpose,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + TOKEN_LIFETIME[purpose]),
      },
    });
    return token;
  }

  /** Marks a token as used and returns its owner. Safe if two requests race. */
  async function consumeToken(tx: Tx, token: string, purpose: TokenPurpose): Promise<string> {
    const now = new Date();
    const [used] = await tx.verificationToken.updateManyAndReturn({
      where: { tokenHash: hashToken(token), purpose, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (!used) {
      throw new ApiError(
        'INVALID_TOKEN',
        'This link has expired or was already used. Please request a new one.',
      );
    }
    return used.userId;
  }

  /** Tells the owner, where there is an email service, about a change to their login. */
  function warnOwner(user: User, change: string) {
    if (config.SMTP_URL) sendEmail(securityChangedEmail(user.email, config.WEB_ORIGIN, change));
  }

  async function startSession(req: Request, userId: string, action: string): Promise<string> {
    const token = createToken();
    const now = new Date();
    await db.$transaction(async (tx) => {
      const session = await tx.session.create({
        data: {
          id: newId('session'),
          userId,
          tokenHash: hashToken(token),
          ipAddress: req.ip,
          userAgent: req.get('user-agent')?.slice(0, 300),
          createdAt: now,
          expiresAt: sessionExpiry(now, now),
        },
      });
      await writeAudit(tx, req, {
        action,
        actorId: userId,
        targetType: 'session',
        targetId: session.id,
      });
    });
    return token;
  }

  return {
    twoFactor,
    warnOwner,

    async register(req: Request, input: RegisterInput): Promise<void> {
      const passwordHash = await hashPassword(input.password);
      const userId = newId('user');
      const merchantId = newId('merchant');
      try {
        const token = await db.$transaction(async (tx) => {
          await tx.user.create({
            data: { id: userId, email: input.email, name: input.name, passwordHash },
          });
          await tx.merchant.create({
            data: {
              id: merchantId,
              name: input.businessName,
              members: { create: { userId, role: 'OWNER' } },
            },
          });
          await writeAudit(tx, req, { action: 'auth.registered', actorId: userId, merchantId });
          return issueToken(tx, userId, 'VERIFY_EMAIL');
        });
        sendEmail(verificationEmail(input.email, config.WEB_ORIGIN, token));
      } catch (error) {
        const emailTaken =
          error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
        if (!emailTaken) throw error;
        // The visitor sees the normal reply; only the mailbox owner learns more.
        sendEmail(accountExistsEmail(input.email, config.WEB_ORIGIN));
      }
    },

    async verifyEmail(req: Request, token: string): Promise<void> {
      await db.$transaction(async (tx) => {
        const userId = await consumeToken(tx, token, 'VERIFY_EMAIL');
        await tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
        await writeAudit(tx, req, { action: 'auth.email_verified', actorId: userId });
      });
    },

    async resendVerification(email: string): Promise<void> {
      const user = await db.user.findUnique({ where: { email } });
      if (!user || user.emailVerifiedAt) return;
      const token = await db.$transaction((tx) => issueToken(tx, user.id, 'VERIFY_EMAIL'));
      sendEmail(verificationEmail(email, config.WEB_ORIGIN, token));
    },

    /** Returns the session token, which exists only in the user's cookie. */
    async login(req: Request, input: LoginInput): Promise<{ user: User; token: string }> {
      const user = await db.user.findUnique({ where: { email: input.email } });
      const passwordOk = await verifyPassword(
        user?.passwordHash ?? (await decoyHash),
        input.password,
      );
      if (!user || !passwordOk) {
        await writeAudit(db, req, { action: 'auth.login_failed', actorId: user?.id });
        throw new ApiError('INVALID_CREDENTIALS', 'The email or password is not correct.');
      }
      if (!user.emailVerifiedAt) {
        throw new ApiError('EMAIL_NOT_VERIFIED', 'Please verify your email address first.');
      }

      // Only after the right password, so that a stranger learns nothing from this.
      if (user.totpEnabledAt) {
        if (!input.code) {
          throw new ApiError(
            'TWO_FACTOR_REQUIRED',
            'Enter the code from your authenticator app, or a recovery code.',
          );
        }
        await limitCodes(user.id);
        await twoFactor.check(user, input.code).catch(async (error: unknown) => {
          await writeAudit(db, req, { action: 'auth.login_failed', actorId: user.id });
          throw error;
        });
      }
      const token = await startSession(req, user.id, 'auth.login_succeeded');
      return { user, token };
    },

    /** A shared account without administrator rights, and only while the setting is on. */
    async startDemo(req: Request): Promise<string> {
      const where = { email: DEMO_EMAIL, shared: true, platformRole: 'USER' as const };
      const user = config.DEMO_LOGIN ? await db.user.findFirst({ where }) : null;
      if (!user) throw new ApiError('NOT_FOUND', 'The demo is not open here.');
      return startSession(req, user.id, 'auth.demo_started');
    },

    /** For changes to how someone logs in, where being logged in is not proof enough. */
    async confirmPassword(user: User, password: string): Promise<void> {
      if (!(await verifyPassword(user.passwordHash, password))) {
        const message = 'The password is not correct.';
        throw new ApiError('VALIDATION_FAILED', message, { fields: { password: message } });
      }
    },

    async changePassword(
      req: Request,
      user: User,
      sessionId: string,
      input: ChangePasswordInput,
    ): Promise<void> {
      if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
        const message = 'The current password is not correct.';
        throw new ApiError('VALIDATION_FAILED', message, { fields: { currentPassword: message } });
      }
      const passwordHash = await hashPassword(input.newPassword);
      await db.$transaction(async (tx) => {
        const now = new Date();
        await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
        await tx.session.updateMany({
          where: { userId: user.id, revokedAt: null, id: { not: sessionId } },
          data: { revokedAt: now },
        });
        // An older reset link must not be able to undo this.
        await tx.verificationToken.updateMany({
          where: { userId: user.id, purpose: 'RESET_PASSWORD', usedAt: null },
          data: { usedAt: now },
        });
        await writeAudit(tx, req, { action: 'auth.password_changed', actorId: user.id });
      });
      warnOwner(user, 'Your password was changed, and your other devices were logged out.');
    },

    async forgotPassword(req: Request, email: string): Promise<void> {
      const user = await db.user.findUnique({ where: { email } });
      if (!user) return;
      const token = await db.$transaction(async (tx) => {
        await writeAudit(tx, req, { action: 'auth.password_reset_requested', targetId: user.id });
        return issueToken(tx, user.id, 'RESET_PASSWORD');
      });
      sendEmail(passwordResetEmail(email, config.WEB_ORIGIN, token));
    },

    async resetPassword(req: Request, input: ResetPasswordInput): Promise<void> {
      const passwordHash = await hashPassword(input.password);
      const user = await db.$transaction(async (tx) => {
        const userId = await consumeToken(tx, input.token, 'RESET_PASSWORD');
        const now = new Date();
        const current = await tx.user.findUniqueOrThrow({ where: { id: userId } });
        const updated = await tx.user.update({
          where: { id: userId },
          // Opening the emailed link also proves the address belongs to them.
          data: { passwordHash, emailVerifiedAt: current.emailVerifiedAt ?? now },
        });
        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await writeAudit(tx, req, { action: 'auth.password_reset', actorId: userId });
        return updated;
      });
      sendEmail(passwordChangedEmail(user.email, config.WEB_ORIGIN));
    },

    /** Only ever touches the given user's own sessions. Returns how many ended. */
    async revokeSessions(
      req: Request,
      userId: string,
      filter: { only: string } | { except: string },
    ): Promise<number> {
      const id = 'only' in filter ? filter.only : { not: filter.except };
      return db.$transaction(async (tx) => {
        const { count } = await tx.session.updateMany({
          where: { id, userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        if (count > 0) {
          await writeAudit(tx, req, {
            action: 'auth.sessions_revoked',
            actorId: userId,
            metadata: { count },
          });
        }
        return count;
      });
    },
  };
}
