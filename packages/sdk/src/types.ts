// Written out by hand so that the package needs nothing else installed. A test
// compares every type with the rules the API uses, so they cannot drift apart.

export type Mode = 'TEST' | 'LIVE';
export type Currency = 'INR' | 'USD' | 'EUR' | 'GBP';
export type PaymentMethod = 'UPI' | 'CARD' | 'NETBANKING';
export type PaymentStatus =
  | 'PENDING'
  | 'AUTHORISED'
  | 'CAPTURED'
  | 'FAILED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

/** Amounts are whole numbers in the smallest unit: 49900 is INR 499.00. */
export type Order = {
  id: string;
  object: 'order';
  mode: Mode;
  amount: number;
  currency: string;
  status: 'CREATED' | 'PAID' | 'EXPIRED' | 'CANCELLED';
  receipt: string | null;
  description: string | null;
  customerId: string | null;
  paymentLinkId: string | null;
  metadata: Record<string, string>;
  expiresAt: string;
  createdAt: string;
};
export type OrderInput = {
  amount: number;
  currency: Currency;
  /** Your own order number. */
  receipt?: string | undefined;
  /** The customer sees this at the checkout. */
  description?: string | undefined;
  customer?: { email: string; name?: string | undefined; phone?: string | undefined } | undefined;
  metadata?: Record<string, string> | undefined;
};

export type CheckoutSession = {
  id: string;
  object: 'checkout_session';
  mode: Mode;
  orderId: string;
  status: 'OPEN' | 'COMPLETED' | 'EXPIRED';
  expiresAt: string;
  /** Send the customer here. */
  url: string;
};
export type CheckoutSessionInput = {
  orderId: string;
  /** Where to go after paying. The website must be listed in your settings. */
  successUrl?: string | undefined;
  cancelUrl?: string | undefined;
};

export type Payment = {
  id: string;
  object: 'payment';
  mode: Mode;
  orderId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  method: PaymentMethod;
  capturedAmount: number;
  refundedAmount: number;
  refundableAmount: number;
  failure: { code: string; message: string } | null;
  createdAt: string;
};
export type PaymentDetail = Payment & {
  history: { from: string | null; to: string; cause: string; at: string }[];
  refunds: Refund[];
};
export type PaymentFilter = ListOptions & {
  status?: PaymentStatus | undefined;
  orderId?: string | undefined;
};

export type Refund = {
  id: string;
  object: 'refund';
  mode: Mode;
  paymentId: string;
  amount: number;
  currency: string;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED';
  reason: string | null;
  failureCode: string | null;
  createdAt: string;
};
export type RefundInput = {
  paymentId: string;
  /** Leave out to refund everything that is left. */
  amount?: number | undefined;
  reason?: string | undefined;
};

export type PaymentLink = {
  id: string;
  object: 'payment_link';
  mode: Mode;
  url: string;
  title: string;
  description: string | null;
  amount: number;
  currency: string;
  status: 'ACTIVE' | 'DISABLED' | 'EXPIRED' | 'COMPLETED';
  maxPayments: number | null;
  paymentsCount: number;
  expiresAt: string | null;
  createdAt: string;
};
export type PaymentLinkInput = {
  title: string;
  description?: string | undefined;
  amount: number;
  currency: Currency;
  maxPayments?: number | undefined;
  expiresAt?: string | undefined;
};

export type EventType =
  | 'payment.created'
  | 'payment.authorised'
  | 'payment.succeeded'
  | 'payment.failed'
  | 'payment.expired'
  | 'payment.cancelled'
  | 'refund.created'
  | 'refund.succeeded'
  | 'refund.failed';

export type Webhook = {
  id: string;
  object: 'webhook';
  mode: Mode;
  url: string;
  events: string[];
  enabled: boolean;
  /** Why it is off. FAILING means that nothing arrived for 5 days. */
  disabledReason: 'MANUAL' | 'FAILING' | null;
  createdAt: string;
};
/** The secret is given only when the webhook is made. Keep it on your server. */
export type NewWebhook = Webhook & { secret: string };
export type WebhookInput = { url: string; events: EventType[] };

type EventOf<Type extends string, Data> = {
  id: string;
  object: 'event';
  type: Type;
  mode: Mode;
  createdAt: string;
  data: Data;
};
/** What arrives at your webhook address. Checking "type" tells you what "data" is. */
export type ForgePayEvent =
  | EventOf<Extract<EventType, `payment.${string}`>, Payment>
  | EventOf<Extract<EventType, `refund.${string}`>, Refund>
  | EventOf<'webhook.test', { message: string }>;

export type ListOptions = { limit?: number | undefined; cursor?: string | undefined };
export type List<T> = { data: T[]; nextCursor: string | null };

export type CheckoutConfig = {
  object: 'checkout_config';
  mode: Mode;
  merchantName: string;
  brandColor: string | null;
  currency: string;
  paymentMethods: PaymentMethod[];
};
