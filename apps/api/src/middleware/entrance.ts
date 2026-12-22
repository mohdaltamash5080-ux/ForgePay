import type { RequestHandler } from 'express';
import proxyAddr from 'proxy-addr';
import type { Config } from '../config.ts';
import { safeEqual } from '../lib/crypto.ts';
import { ApiError } from '../lib/errors.ts';

const VIA_WEBSITE = /^\/via\/([\w-]{20,200})(\/.*)$/;

/**
 * Works out the visitor's real address, which the rate limits depend on.
 *
 * Every server a request passes writes down who called it. How many of those
 * notes can be believed depends on the way in: through our website there is one
 * more. The website proves itself with a secret at the start of the address, so
 * nobody who calls the API directly can pass off a note of their own.
 */
export function identifyVisitor(config: Config): RequestHandler {
  const { PROXY_SECRET, TRUST_PROXY_HOPS } = config;
  return (req, _res, next) => {
    let hops = TRUST_PROXY_HOPS;
    if (PROXY_SECRET) {
      const [, secret, rest] = VIA_WEBSITE.exec(req.url) ?? [];
      if (secret && rest) {
        // Removed before anything can write the address to the log.
        req.url = rest;
        req.originalUrl = rest;
        if (!safeEqual(secret, PROXY_SECRET)) {
          throw new ApiError('NOT_FOUND', 'There is nothing at this address.');
        }
      } else {
        hops = Math.max(TRUST_PROXY_HOPS - 1, 0);
      }
    }
    const ip = proxyAddr(req, (_address, index) => index < hops);
    Object.defineProperty(req, 'ip', { value: ip });
    next();
  };
}

/** PostgreSQL text cannot hold a zero byte, and no honest visitor sends one. */
export const refuseZeroBytes: RequestHandler = (req, _res, next) => {
  if (/%00/.test(req.url)) {
    throw new ApiError(
      'VALIDATION_FAILED',
      'The address contains a character that is not allowed.',
    );
  }
  next();
};

/** The same for JSON, together with halves of emoji, which are not valid text. */
export function plainTextOnly(key: string, value: unknown): unknown {
  for (const text of [key, value]) {
    if (typeof text === 'string' && (text.includes('\0') || !text.isWellFormed())) {
      throw new SyntaxError('The text contains a character that is not allowed');
    }
  }
  return value;
}
