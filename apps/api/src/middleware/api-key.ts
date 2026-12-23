import type { ApiScope } from '@forgepay/contracts';
import type { ApiKey } from '@forgepay/db';
import type { TenantScope } from '@forgepay/engine';
import type { Request, RequestHandler } from 'express';
import type { Deps } from '../deps.ts';
import { hashToken } from '../lib/crypto.ts';
import { ApiError } from '../lib/errors.ts';
import { enforceRateLimit } from '../lib/rate-limit.ts';

type ApiKeyContext = { key: ApiKey; scope: TenantScope };

declare global {
  namespace Express {
    interface Request {
      apiKey?: ApiKeyContext;
    }
  }
}

const KEY_FORMAT = /^Bearer (fp_(test|live)_(sk|pk)_[A-Za-z0-9]{40})$/;
const BAD_KEYS_PER_IP = { name: 'bad-key-ip', max: 30, windowSeconds: 60 };
const REQUESTS_PER_KEY = { name: 'api-key', max: 600, windowSeconds: 60 };
/** For all keys that visitors made in the shared demo together. */
const VISITOR_KEYS = { name: 'api-shared-demo', max: 60, windowSeconds: 60 };

/**
 * Checks the key in "Authorization: Bearer fp_test_sk_...". Secret keys act for
 * the merchant. Public keys (pk) only open the few routes that ask for one.
 */
export function requireApiKey(deps: Deps, kind: ApiKey['kind'] = 'SECRET'): RequestHandler {
  const { db } = deps;
  return async (req, _res, next) => {
    const refuse = async () => {
      await enforceRateLimit(deps, BAD_KEYS_PER_IP, req.ip ?? 'unknown');
      return new ApiError('INVALID_API_KEY', 'The API key is missing or not valid.');
    };
    const [, secret, mode, type] = KEY_FORMAT.exec(req.get('authorization') ?? '') ?? [];
    if (!secret) throw await refuse();
    if (type !== (kind === 'SECRET' ? 'sk' : 'pk')) {
      throw new ApiError(
        'INVALID_API_KEY',
        kind === 'SECRET'
          ? 'This is a public key. Use a secret key, and only from your server.'
          : 'Use a public key here. Never put a secret key in a web page.',
      );
    }
    if (mode === 'live') throw new ApiError('LIVE_MODE_DISABLED', 'Live mode is not available.');

    const found = await db.apiKey.findUnique({
      where: { keyHash: hashToken(secret) },
      include: { merchant: { select: { status: true, shared: true } } },
    });
    const now = new Date();
    const usable =
      found?.kind === kind &&
      found.mode === 'TEST' &&
      !found.revokedAt &&
      !(found.expiresAt && found.expiresAt <= now);
    if (!found || !usable) throw await refuse();
    if (found.merchant.status !== 'ACTIVE') {
      throw new ApiError('MERCHANT_SUSPENDED', 'This merchant account is suspended.');
    }
    await enforceRateLimit(deps, REQUESTS_PER_KEY, found.id);
    if (found.merchant.shared && !found.protected) {
      await enforceRateLimit(deps, VISITOR_KEYS, found.merchantId);
    }

    const minuteAgo = new Date(now.getTime() - 60_000);
    if (!found.lastUsedAt || found.lastUsedAt < minuteAgo) {
      await db.apiKey.updateMany({ where: { id: found.id }, data: { lastUsedAt: now } });
    }
    req.apiKey = { key: found, scope: { merchantId: found.merchantId, mode: found.mode } };
    next();
  };
}

export const requireScope =
  (needed: ApiScope): RequestHandler =>
  (req, _res, next) => {
    if (!getApiKey(req).key.scopes.includes(needed)) {
      throw new ApiError('INSUFFICIENT_SCOPE', `This API key does not have "${needed}" access.`);
    }
    next();
  };

/** For handlers behind requireApiKey. */
export function getApiKey(req: Request): ApiKeyContext {
  if (!req.apiKey) throw new Error('This route is missing requireApiKey');
  return req.apiKey;
}
