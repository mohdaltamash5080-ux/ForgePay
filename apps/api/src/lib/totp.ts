import { createHmac, randomBytes } from 'node:crypto';

// Codes from authenticator apps (RFC 6238): the app and ForgePay share a secret,
// and both work out the same six digits from it and the time.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

/** Writes bytes as the letters and digits that authenticator apps expect. */
export function toBase32(bytes: Buffer): string {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  const groups = bits.match(/.{1,5}/g) ?? [];
  return groups.map((group) => ALPHABET[parseInt(group.padEnd(5, '0'), 2)]).join('');
}

function fromBase32(text: string): Buffer {
  const bits = [...text].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

/** 160 random bits, the length the standard recommends. */
export const createTotpSecret = () => toBase32(randomBytes(20));

export const totpStep = (now: Date) => Math.floor(now.getTime() / 1000 / STEP_SECONDS);

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = digest.at(-1)! & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The half-minute a code belongs to, or null. Allows for a clock that is slightly off. */
export function findTotpStep(secret: string, code: string, now: Date): number | null {
  const current = totpStep(now);
  return [current, current - 1, current + 1].find((s) => totpCode(secret, s) === code) ?? null;
}

export const totpUri = (secret: string, email: string) =>
  `otpauth://totp/ForgePay:${encodeURIComponent(email)}?secret=${secret}&issuer=ForgePay`;

/** Ten codes of 80 random bits, for someone who has lost their phone. */
export const createRecoveryCodes = () =>
  Array.from({ length: 10 }, () => toBase32(randomBytes(10)).match(/.{4}/g)!.join('-'));

/** People may type a recovery code in small letters or without the dashes. */
export const tidyCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
