import { z } from 'zod';

export * from './dashboard.ts';
export * from './developers.ts';
export * from './payments.ts';

// Shapes shared by the API and the web app, so both sides agree on them.

// ------------------------------------------------------------------ Errors

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'INVALID_CREDENTIALS',
  'EMAIL_NOT_VERIFIED',
  'INVALID_TOKEN',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'INVALID_ORIGIN',
  'INVALID_CSRF_TOKEN',
  'MERCHANT_SUSPENDED',
  'NOT_FOUND',
  'RATE_LIMITED',
  'INVALID_API_KEY',
  'INSUFFICIENT_SCOPE',
  'LIVE_MODE_DISABLED',
  'IDEMPOTENCY_KEY_REQUIRED',
  'IDEMPOTENCY_KEY_REUSED',
  'REQUEST_IN_PROGRESS',
  'ORDER_NOT_PAYABLE',
  'PAYMENT_IN_PROGRESS',
  'PAYMENT_NOT_REFUNDABLE',
  'REFUND_EXCEEDS_BALANCE',
  'RETURN_URL_NOT_ALLOWED',
  'CHECKOUT_SESSION_CLOSED',
  'PAYMENT_LINK_CLOSED',
  'WEBHOOK_URL_NOT_ALLOWED',
  'LIMIT_REACHED',
  'EMAIL_UNAVAILABLE',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type ApiErrorBody = {
  error: {
    code: ErrorCode;
    message: string;
    requestId: string;
    fields?: Record<string, string>;
  };
};

export type ApiSuccessBody<T> = { data: T };

// ---------------------------------------------------------- Authentication

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Enter a valid email address, like name@example.com'));

const newPassword = z
  .string()
  .min(12, 'Use at least 12 characters')
  .max(128, 'Use at most 128 characters');

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'This link is incomplete');

export const registerInput = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(100),
  businessName: z.string().trim().min(1, 'Enter your business name').max(100),
  email,
  password: newPassword,
});

export const loginInput = z.object({
  email,
  password: z.string().min(1, 'Enter your password').max(128),
});

export const emailInput = z.object({ email });
export const verifyEmailInput = z.object({ token });
export const resetPasswordInput = z.object({ token, password: newPassword });

export type RegisterInput = z.infer<typeof registerInput>;
export type LoginInput = z.infer<typeof loginInput>;
export type ResetPasswordInput = z.infer<typeof resetPasswordInput>;

// --------------------------------------------------------------- Merchants

export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(64).optional(),
});

export type MerchantSummary = {
  id: string;
  name: string;
  status: 'ACTIVE' | 'SUSPENDED';
  defaultCurrency: string;
  role: 'OWNER' | 'MEMBER';
};

export type MerchantSettings = MerchantSummary & {
  brandColor: string | null;
  returnOrigins: string[];
};

export type CurrentUser = {
  user: { id: string; name: string; email: string; platformRole: 'USER' | 'ADMIN' };
  merchants: MerchantSummary[];
  /** Send this back in the X-CSRF-Token header on every change. */
  csrfToken: string;
};

export type SessionSummary = {
  id: string;
  current: boolean;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
};
