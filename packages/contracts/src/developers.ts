import { z } from 'zod';
import { CURRENCIES } from './payments.ts';

// API keys, webhooks and payment links: what the dashboard and the public API
// send, and what they get back.

const text = (max: number) => z.string().trim().min(1).max(max);
const mode = z.enum(['TEST', 'LIVE']);

// ---------------------------------------------------------------- API keys

export const API_SCOPES = [
  'orders:read',
  'orders:write',
  'payments:read',
  'refunds:read',
  'refunds:write',
  'payment_links:read',
  'payment_links:write',
  'webhooks:read',
  'webhooks:write',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const createApiKeyInput = z
  .strictObject({
    name: z.string().trim().min(1, 'Give the key a name').max(60),
    kind: z.enum(['PUBLIC', 'SECRET']),
    scopes: z.array(z.enum(API_SCOPES)).default([]),
  })
  .refine(({ kind, scopes }) => kind === 'PUBLIC' || scopes.length > 0, {
    message: 'Choose at least one permission',
    path: ['scopes'],
  })
  .refine(({ kind, scopes }) => kind === 'SECRET' || scopes.length === 0, {
    message: 'Public keys have no permissions',
    path: ['scopes'],
  });

/** How long the old key keeps working after it is replaced. Zero stops it at once. */
export const rotateApiKeyInput = z.strictObject({
  overlapHours: z.number().int().min(0).max(168),
});

export type ApiKeyRow = {
  id: string;
  kind: 'PUBLIC' | 'SECRET';
  name: string;
  /** The whole key if it is public, or just its beginning if it is secret. */
  display: string;
  scopes: string[];
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED';
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
};
/** Sent once, when the key is made. ForgePay keeps only a hash of it. */
export type NewApiKey = ApiKeyRow & { key: string };

// ---------------------------------------------------------------- Webhooks

export const WEBHOOK_EVENTS = [
  'payment.created',
  'payment.authorised',
  'payment.succeeded',
  'payment.failed',
  'payment.expired',
  'payment.cancelled',
  'refund.created',
  'refund.succeeded',
  'refund.failed',
] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENTS)[number];

const webhookUrl = z.url('Enter a full address, like https://shop.example/webhooks').max(2000);
const webhookEvents = z.array(z.enum(WEBHOOK_EVENTS)).min(1, 'Choose at least one event');

export const createWebhookInput = z.strictObject({ url: webhookUrl, events: webhookEvents });
export const updateWebhookInput = z
  .strictObject({ url: webhookUrl, events: webhookEvents, enabled: z.boolean() })
  .partial();
export type CreateWebhookInput = z.infer<typeof createWebhookInput>;
export type UpdateWebhookInput = z.infer<typeof updateWebhookInput>;

export const webhookBody = z.strictObject({
  id: z.string(),
  object: z.literal('webhook'),
  mode,
  url: z.string(),
  events: z.array(z.string()),
  enabled: z.boolean(),
  disabledReason: z
    .enum(['MANUAL', 'FAILING'])
    .nullable()
    .describe('Why it is off. FAILING means that nothing arrived for 5 days.'),
  createdAt: z.iso.datetime(),
});
export type WebhookBody = z.infer<typeof webhookBody>;
export const newWebhookBody = webhookBody.extend({
  secret: z.string().describe('Checks signatures. Shown only in this answer.'),
});
export type NewWebhookBody = z.infer<typeof newWebhookBody>;

export const deliveriesQuery = z.strictObject({
  status: z.enum(['PENDING', 'SUCCEEDED', 'FAILED', 'DEAD']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(200).optional(),
});
export type DeliveriesQuery = z.infer<typeof deliveriesQuery>;

/** One attempt to deliver one event. */
export type DeliveryRow = {
  id: string;
  eventId: string;
  eventType: string;
  attemptNumber: number;
  /** FAILED will be tried again. DEAD will not, unless someone asks. */
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'DEAD';
  responseStatus: number | null;
  errorMessage: string | null;
  durationMs: number | null;
  scheduledFor: string;
  finishedAt: string | null;
};
export type DeliveryDetail = DeliveryRow & { requestBody: string; responseBody: string | null };

// ----------------------------------------------------------- Payment links

export const createPaymentLinkInput = z.strictObject({
  title: z.string().trim().min(1, 'Say what the payment is for').max(100),
  description: text(255).optional(),
  amount: z
    .number('Enter an amount')
    .int('Use a whole number in the smallest unit, such as 49900 for INR 499.00')
    .min(100, 'Enter at least 1.00')
    .max(10_000_000_000, 'The amount is too large'),
  currency: z.enum(CURRENCIES),
  maxPayments: z
    .number()
    .int()
    .min(1, 'Allow at least one payment')
    .max(1_000_000)
    .optional()
    .describe('Leave out for no limit.'),
  expiresAt: z.iso.datetime({ offset: true }).optional().describe('Leave out for no end date.'),
});
export type CreatePaymentLinkInput = z.infer<typeof createPaymentLinkInput>;
export const updatePaymentLinkInput = z.strictObject({ enabled: z.boolean() });

export const paymentLinkBody = z.strictObject({
  id: z.string(),
  object: z.literal('payment_link'),
  mode,
  url: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  amount: z.number().int(),
  currency: z.string(),
  status: z
    .enum(['ACTIVE', 'DISABLED', 'EXPIRED', 'COMPLETED'])
    .describe('COMPLETED means maxPayments has been reached.'),
  maxPayments: z.number().int().nullable(),
  paymentsCount: z.number().int(),
  expiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type PaymentLinkBody = z.infer<typeof paymentLinkBody>;

/** What anyone who opens a payment link may see. */
export type PublicPaymentLink = {
  merchantName: string;
  brandColor: string | null;
  title: string;
  description: string | null;
  amount: number;
  currency: string;
  status: PaymentLinkBody['status'];
};

export const startPaymentLinkInput = z.strictObject({
  name: z.string().trim().min(1, 'Enter your name').max(100),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(z.email('Enter a valid email address, like name@example.com')),
});
export type StartPaymentLinkInput = z.infer<typeof startPaymentLinkInput>;

export const listQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});
export type ListQuery = z.infer<typeof listQuery>;

/** What a merchant's web page may read with a public key. */
export const checkoutConfigBody = z.strictObject({
  object: z.literal('checkout_config'),
  mode,
  merchantName: z.string(),
  brandColor: z.string().nullable(),
  currency: z.string(),
  paymentMethods: z.array(z.enum(['UPI', 'CARD', 'NETBANKING'])),
});
export type CheckoutConfigBody = z.infer<typeof checkoutConfigBody>;
