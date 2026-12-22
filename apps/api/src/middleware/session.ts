import type { Session, User } from '@forgepay/db';
import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import type { Config } from '../config.ts';
import type { Deps } from '../deps.ts';
import { createCsrfToken, hashToken, safeEqual } from '../lib/crypto.ts';
import { ApiError } from '../lib/errors.ts';

const DAY = 86_400_000;
const IDLE_LIFETIME = 7 * DAY;
const MAX_LIFETIME = 30 * DAY;
const TOUCH_INTERVAL = 5 * 60_000;

type AuthContext = { user: User; session: Session };

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const isProduction = (config: Config) => config.NODE_ENV === 'production';

// The "__Host-" prefix makes browsers insist on HTTPS and a single exact host.
const cookieName = (config: Config) =>
  isProduction(config) ? '__Host-forgepay_session' : 'forgepay_session';

const cookieOptions = (config: Config): CookieOptions => ({
  httpOnly: true, // page scripts cannot read it
  secure: isProduction(config),
  sameSite: 'lax',
  path: '/',
});

export function setSessionCookie(res: Response, config: Config, token: string) {
  res.cookie(cookieName(config), token, { ...cookieOptions(config), maxAge: MAX_LIFETIME });
}

export function clearSessionCookie(res: Response, config: Config) {
  res.clearCookie(cookieName(config), cookieOptions(config));
}

/** Sessions end after 7 unused days, and after 30 days no matter what. */
export function sessionExpiry(createdAt: Date, now = new Date()): Date {
  return new Date(Math.min(now.getTime() + IDLE_LIFETIME, createdAt.getTime() + MAX_LIFETIME));
}

/** Every change must come from our own web app, not from another site. */
export function requireTrustedOrigin({ config }: Deps): RequestHandler {
  return (req, _res, next) => {
    const readOnly = req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
    if (!readOnly && req.get('origin') !== config.WEB_ORIGIN) {
      throw new ApiError('INVALID_ORIGIN', 'This request did not come from the ForgePay website.');
    }
    next();
  };
}

/** Loads the logged-in user, or refuses the request. Also checks CSRF on changes. */
export function requireSession({ config, db }: Deps): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = req.cookies[cookieName(config)];
    const session =
      typeof token === 'string'
        ? await db.session.findUnique({
            where: { tokenHash: hashToken(token) },
            include: { user: true },
          })
        : null;
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now) {
      throw new ApiError('UNAUTHENTICATED', 'Please log in to continue.');
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const expected = createCsrfToken(config.APP_SECRET, session.id);
      if (!safeEqual(req.get('x-csrf-token') ?? '', expected)) {
        throw new ApiError('INVALID_CSRF_TOKEN', 'Please refresh the page and try again.');
      }
    }

    if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL) {
      await db.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { lastSeenAt: now, expiresAt: sessionExpiry(session.createdAt, now) },
      });
    }

    const { user, ...rest } = session;
    req.auth = { user, session: rest };
    next();
  };
}

/** For handlers behind requireSession. */
export function getAuth(req: Request): AuthContext {
  if (!req.auth) throw new Error('This route is missing requireSession');
  return req.auth;
}

const ADMIN_LOGIN_LIFETIME = 12 * 3_600_000;

/** Platform administrators only. Others see "not found", so admin routes stay hidden. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (getAuth(req).user.platformRole !== 'ADMIN') {
    throw new ApiError('NOT_FOUND', 'There is nothing at this address.');
  }
  // They can see and stop every business, so an old, forgotten login is not enough.
  if (Date.now() - getAuth(req).session.createdAt.getTime() > ADMIN_LOGIN_LIFETIME) {
    throw new ApiError('UNAUTHENTICATED', 'Please log in again to use the admin pages.');
  }
  next();
};
