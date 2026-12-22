import { createHmac, timingSafeEqual } from 'node:crypto';
import { ForgePaySignatureError } from './errors.ts';
import type { ForgePayEvent } from './types.ts';

type Options = {
  /** How old a message may be, in seconds. */
  tolerance?: number;
  now?: Date;
};

/**
 * Checks that a webhook really came from ForgePay, and returns its event.
 *
 * Pass the body exactly as it arrived, before anything parses it: even a changed
 * space breaks the signature. The same event can arrive twice, so skip any
 * event.id that you have already dealt with.
 */
export function readWebhook(
  rawBody: string | Uint8Array,
  signature: string | null | undefined,
  secret: string,
  { tolerance = 300, now = new Date() }: Options = {},
): ForgePayEvent {
  if (!secret) throw new TypeError('The webhook signing secret is missing');
  if (typeof rawBody !== 'string' && !(rawBody instanceof Uint8Array)) {
    throw new TypeError('Pass the raw body as text or bytes, not a parsed object');
  }
  const [, time, received] = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(signature ?? '') ?? [];
  if (!time || !received) {
    throw new ForgePaySignatureError('The ForgePay-Signature header is missing or malformed');
  }
  const expected = createHmac('sha256', secret).update(`${time}.`).update(rawBody).digest();
  if (!timingSafeEqual(expected, Buffer.from(received, 'hex'))) {
    throw new ForgePaySignatureError('The signature does not match');
  }
  if (Math.abs(now.getTime() / 1000 - Number(time)) > tolerance) {
    throw new ForgePaySignatureError('The message is too old');
  }
  const text = typeof rawBody === 'string' ? rawBody : new TextDecoder().decode(rawBody);
  return JSON.parse(text) as ForgePayEvent;
}
