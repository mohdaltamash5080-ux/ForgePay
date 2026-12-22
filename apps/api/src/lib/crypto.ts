import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256 random bits: too many possibilities to guess. */
export const createToken = () => randomBytes(32).toString('base64url');

/**
 * Tokens are stored only as hashes, so a stolen database contains no usable
 * tokens. A fast hash is enough because the input is already random; passwords
 * are not, which is why they use Argon2id instead.
 */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const createCsrfToken = (secret: string, sessionId: string) =>
  createHmac('sha256', secret).update(`csrf:${sessionId}`).digest('base64url');

/**
 * Worked out from the session ID, so it never has to be stored: a repeated
 * request can be given the same link again.
 */
export const createCheckoutToken = (secret: string, checkoutSessionId: string) =>
  createHmac('sha256', secret).update(`checkout:${checkoutSessionId}`).digest('base64url');

/** The token follows "#", so browsers never send it to a server by accident. */
export const checkoutUrl = (
  config: { WEB_ORIGIN: string; APP_SECRET: string },
  checkoutSessionId: string,
) => `${config.WEB_ORIGIN}/checkout#${createCheckoutToken(config.APP_SECRET, checkoutSessionId)}`;

/** Compares in constant time, so response timing reveals nothing. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
