import { z } from 'zod';

// The public payment API: what merchants send, and what they get back.
// Amounts are whole numbers in the smallest unit: 49900 means INR 499.00.

/** Currencies that have two decimal places. */
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'] as const;

const amount = z
  .number()
  .int('Use a whole number in the smallest unit, such as 49900 for INR 499.00')
  .positive('The amount must be greater than zero')
  .max(10_000_000_000, 'The amount is too large');

const text = (max: number) => z.string().trim().min(1).max(max);

export const createOrderInput = z.strictObject({
  amount,
  currency: z.enum(CURRENCIES),
  receipt: text(64).optional(),
  description: text(255).optional(),
  customer: z
    .strictObject({
      email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
      name: text(100).optional(),
      phone: z
        .string()
        .regex(/^\+?[0-9 ()-]{6,20}$/)
        .optional(),
    })
    .optional(),
  metadata: z
    .record(z.string().min(1).max(40), z.string().max(500))
    .refine((value) => Object.keys(value).length <= 20, 'Use at most 20 entries')
    .default({}),
});

export const createCheckoutSessionInput = z.strictObject({
  orderId: text(64),
  successUrl: z.url().max(2000).optional(),
  cancelUrl: z.url().max(2000).optional(),
});

export const createRefundInput = z.strictObject({
  paymentId: text(64),
  /** Leave out to refund everything that is left. */
  amount: amount.optional(),
  reason: text(255).optional(),
});

/** Deliberately has no amount: the customer cannot choose what to pay. */
export const payInput = z.strictObject({ instrument: text(64) });

export const PAYMENT_STATUS_FILTER = [
  'PENDING',
  'AUTHORISED',
  'CAPTURED',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;

export const listPaymentsQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
  status: z.enum(PAYMENT_STATUS_FILTER).optional(),
  orderId: z.string().max(64).optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderInput>;
export type CreateCheckoutSessionInput = z.infer<typeof createCheckoutSessionInput>;
export type CreateRefundInput = z.infer<typeof createRefundInput>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuery>;

const mode = z.enum(['TEST', 'LIVE']);
const timestamp = z.iso.datetime();
const minorUnits = z.number().int().describe('In the smallest unit: 49900 is INR 499.00.');

export const orderBody = z.strictObject({
  id: z.string(),
  object: z.literal('order'),
  mode,
  amount: minorUnits,
  currency: z.string(),
  status: z.enum(['CREATED', 'PAID', 'EXPIRED', 'CANCELLED']),
  receipt: z.string().nullable(),
  description: z.string().nullable(),
  customerId: z.string().nullable(),
  paymentLinkId: z.string().nullable(),
  metadata: z.record(z.string(), z.string()),
  expiresAt: timestamp,
  createdAt: timestamp,
});
export type OrderBody = z.infer<typeof orderBody>;

export const paymentBody = z.strictObject({
  id: z.string(),
  object: z.literal('payment'),
  mode,
  orderId: z.string(),
  amount: minorUnits,
  currency: z.string(),
  status: z.enum(PAYMENT_STATUS_FILTER),
  method: z.enum(['UPI', 'CARD', 'NETBANKING']),
  capturedAmount: minorUnits,
  refundedAmount: minorUnits,
  refundableAmount: minorUnits,
  failure: z.strictObject({ code: z.string(), message: z.string() }).nullable(),
  createdAt: timestamp,
});
export type PaymentBody = z.infer<typeof paymentBody>;

export const refundBody = z.strictObject({
  id: z.string(),
  object: z.literal('refund'),
  mode,
  paymentId: z.string(),
  amount: minorUnits,
  currency: z.string(),
  status: z.enum(['PENDING', 'SUCCEEDED', 'FAILED']),
  reason: z.string().nullable(),
  failureCode: z.string().nullable(),
  createdAt: timestamp,
});
export type RefundBody = z.infer<typeof refundBody>;

export const paymentDetailBody = paymentBody.extend({
  history: z.array(
    z.strictObject({
      from: z.string().nullable(),
      to: z.string(),
      cause: z.string(),
      at: timestamp,
    }),
  ),
  refunds: z.array(refundBody),
});
export type PaymentDetailBody = z.infer<typeof paymentDetailBody>;

export const checkoutSessionBody = z.strictObject({
  id: z.string(),
  object: z.literal('checkout_session'),
  mode,
  orderId: z.string(),
  status: z.enum(['OPEN', 'COMPLETED', 'EXPIRED']),
  expiresAt: timestamp,
});
export type CheckoutSessionBody = z.infer<typeof checkoutSessionBody>;
export const newCheckoutSessionBody = checkoutSessionBody.extend({
  url: z.string().describe('Send the customer here.'),
});

/** What the customer's browser may see. */
export type CheckoutView = {
  sandbox: true;
  merchantName: string;
  brandColor: string | null;
  customer: { name: string | null; email: string } | null;
  status: 'OPEN' | 'COMPLETED' | 'EXPIRED';
  order: { id: string; amount: number; currency: string; description: string | null };
  payment:
    | (Pick<PaymentBody, 'id' | 'status' | 'method' | 'failure' | 'refundedAmount'> & {
        paidAt: string | null;
      })
    | null;
  instruments: { id: string; method: string; label: string; description: string }[];
  successUrl: string | null;
  cancelUrl: string | null;
  expiresAt: string;
};
