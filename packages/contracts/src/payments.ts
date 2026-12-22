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

type PaymentStatusName = (typeof PAYMENT_STATUS_FILTER)[number];

export type OrderBody = {
  id: string;
  object: 'order';
  mode: 'TEST' | 'LIVE';
  amount: number;
  currency: string;
  status: 'CREATED' | 'PAID' | 'EXPIRED' | 'CANCELLED';
  receipt: string | null;
  description: string | null;
  customerId: string | null;
  metadata: Record<string, string>;
  expiresAt: string;
  createdAt: string;
};

export type PaymentBody = {
  id: string;
  object: 'payment';
  mode: 'TEST' | 'LIVE';
  orderId: string;
  amount: number;
  currency: string;
  status: PaymentStatusName;
  method: 'UPI' | 'CARD' | 'NETBANKING';
  capturedAmount: number;
  refundedAmount: number;
  refundableAmount: number;
  failure: { code: string; message: string } | null;
  createdAt: string;
};

export type PaymentDetailBody = PaymentBody & {
  history: { from: string | null; to: string; cause: string; at: string }[];
  refunds: RefundBody[];
};

export type RefundBody = {
  id: string;
  object: 'refund';
  mode: 'TEST' | 'LIVE';
  paymentId: string;
  amount: number;
  currency: string;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
  reason: string | null;
  failureCode: string | null;
  createdAt: string;
};

export type CheckoutSessionBody = {
  id: string;
  object: 'checkout_session';
  mode: 'TEST' | 'LIVE';
  orderId: string;
  status: 'OPEN' | 'COMPLETED' | 'EXPIRED';
  expiresAt: string;
};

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
