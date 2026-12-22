import { randomInt } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const LENGTH = 22; // about 131 bits of randomness

export const ID_PREFIX = {
  user: 'usr',
  session: 'ses',
  verificationToken: 'vtk',
  merchant: 'mer',
  apiKey: 'key',
  auditLog: 'aud',
  customer: 'cus',
  paymentLink: 'plk',
  order: 'ord',
  checkoutSession: 'chk',
  payment: 'pay',
  paymentStatusChange: 'psc',
  paymentAttempt: 'pat',
  refund: 'ref',
  dispute: 'dsp',
  riskFlag: 'rsk',
  ledgerAccount: 'lac',
  ledgerTransaction: 'ltx',
  ledgerEntry: 'len',
  reconciliationRun: 'rcr',
  reconciliationIssue: 'rci',
  webhookEndpoint: 'whe',
  webhookEvent: 'evt',
  webhookDelivery: 'whd',
  idempotencyRecord: 'idm',
  sandboxCharge: 'sbx_ch',
  sandboxRefund: 'sbx_rf',
} as const;

/** A secret key: 40 random characters, about 238 bits. */
export const newApiSecret = (mode: 'test' | 'live') => `fp_${mode}_sk_${randomText(40)}`;

/** A public key. It can only read what any visitor to the checkout can see. */
export const newPublicKey = (mode: 'test' | 'live') => `fp_${mode}_pk_${randomText(40)}`;

/** Signs webhooks for one endpoint. */
export const newWebhookSecret = () => `whsec_${randomText(40)}`;

/** The end of a payment link's address: about 95 bits, so it cannot be guessed. */
export const newLinkSlug = () => randomText(16);

/** Creates an ID such as "ord_4fT0...". The prefix makes IDs readable in logs. */
export function newId(kind: keyof typeof ID_PREFIX): string {
  return `${ID_PREFIX[kind]}_${randomText(LENGTH)}`;
}

export type IdKind = keyof typeof ID_PREFIX;

function randomText(length: number): string {
  let text = '';
  for (let i = 0; i < length; i++) text += ALPHABET[randomInt(ALPHABET.length)];
  return text;
}
