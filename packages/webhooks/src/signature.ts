import { createHmac, timingSafeEqual } from 'node:crypto';

const TOLERANCE_SECONDS = 300;

const digest = (secret: string, timestamp: number, body: string) =>
  createHmac('sha256', secret).update(`${timestamp}.${body}`).digest();

/**
 * The value of the ForgePay-Signature header: "t=<seconds>,v1=<HMAC-SHA256>".
 * The time is part of what is signed, so an old request cannot be given a new
 * time and sent again.
 */
export function signWebhook(secret: string, body: string, now: Date): string {
  const timestamp = Math.floor(now.getTime() / 1000);
  return `t=${timestamp},v1=${digest(secret, timestamp, body).toString('hex')}`;
}

/** What a merchant's server does with that header. */
export function verifyWebhook(secret: string, body: string, header: string, now: Date): boolean {
  const [, time, signature] = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header) ?? [];
  if (!time || !signature) return false;
  const timestamp = Number(time);
  if (Math.abs(now.getTime() / 1000 - timestamp) > TOLERANCE_SECONDS) return false;
  return timingSafeEqual(digest(secret, timestamp, body), Buffer.from(signature, 'hex'));
}
