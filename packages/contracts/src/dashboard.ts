import { z } from 'zod';
import type { DisputeBody } from './admin.ts';
import {
  PAYMENT_STATUS_FILTER,
  type OrderBody,
  type PaymentBody,
  type RefundBody,
} from './payments.ts';

// What the merchant dashboard asks for and receives.

// Far beyond anything real, and dates at the edge of the calendar break sums.
const day = z.iso
  .date()
  .refine((text) => text >= '2000-01-01' && text < '2100-01-01', 'Choose a year from 2000 to 2099');
const timeZone = z
  .string()
  .max(64)
  // Names only. JavaScript also takes "+05:30", which PostgreSQL reads backwards.
  .regex(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/, 'Unknown time zone')
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, 'Unknown time zone')
  .default('UTC');

/** Whole days in the viewer's own time zone. Both ends are included. */
const range = { from: day.optional(), to: day.optional(), timeZone };
const cursorPage = {
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(200).optional(),
};
const search = z.string().trim().max(100).optional();
const inOrder = (value: { from?: string | undefined; to?: string | undefined }) =>
  !value.from || !value.to || value.from <= value.to;
const RANGE_ERROR = { message: 'The start date must not be after the end date', path: ['from'] };

export const overviewQuery = z
  .strictObject({
    from: day,
    to: day,
    timeZone,
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
  })
  .refine(inOrder, RANGE_ERROR)
  .refine(({ from, to }) => Date.parse(to) - Date.parse(from) <= 366 * 86_400_000, {
    message: 'Choose at most one year',
    path: ['from'],
  });

const transactionFilters = {
  ...range,
  status: z.enum(PAYMENT_STATUS_FILTER).optional(),
  method: z.enum(['UPI', 'CARD', 'NETBANKING']).optional(),
  q: search,
};
export const transactionsQuery = z
  .strictObject({ ...transactionFilters, ...cursorPage })
  .refine(inOrder, RANGE_ERROR);
export const transactionsExportQuery = z
  .strictObject(transactionFilters)
  .refine(inOrder, RANGE_ERROR);
export const refundsQuery = z.strictObject({
  status: z.enum(['PENDING', 'SUCCEEDED', 'FAILED']).optional(),
  ...cursorPage,
});
export const customersQuery = z.strictObject({ q: search, ...cursorPage });

export const dashboardRefundInput = z.strictObject({
  amount: z.number().int().positive().max(10_000_000_000).optional(),
  reason: z.string().trim().min(1).max(255).optional(),
});

export const testCheckoutInput = z.strictObject({
  amount: z.number('Enter an amount').int().min(100, 'Enter at least 1.00').max(10_000_000_000),
  description: z.string().trim().min(1).max(255).optional(),
});

const returnOrigin = z
  .string()
  .trim()
  .max(255)
  .transform((value, context) => {
    let url: URL | undefined;
    try {
      url = new URL(value);
    } catch {
      // handled below
    }
    const local = url?.hostname === 'localhost' || url?.hostname === '127.0.0.1';
    const safe = url?.protocol === 'https:' || (url?.protocol === 'http:' && local);
    const bare = url && url.href === `${url.origin}/`;
    if (!url || !safe || !bare) {
      context.addIssue({
        code: 'custom',
        message: 'Use an address like https://shop.example, with no path',
      });
      return z.NEVER;
    }
    return url.origin;
  });

export const updateMerchantInput = z
  .strictObject({
    name: z.string().trim().min(1, 'Enter a business name').max(100),
    brandColor: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #4f46e5')
      .toLowerCase()
      .nullable(),
    returnOrigins: z.array(returnOrigin).max(10, 'Use at most 10 addresses'),
  })
  .partial();

export const analyticsQuery = overviewQuery;
/** One period beside the period of the same length just before it. */
export type Analytics = {
  currency: string;
  currencies: string[];
  current: PeriodTotals;
  previous: PeriodTotals & { from: string; to: string };
  /** Why payments failed, most common first. */
  failures: { code: string; message: string; count: number }[];
  /** Successful payments by hour of the day, 0 to 23, in the viewer's time zone. */
  hours: { hour: number; payments: number; volume: number }[];
};
export type PeriodTotals = {
  volume: number;
  successful: number;
  failed: number;
  successRate: number | null;
  /** The average successful payment. Null when there are none. */
  average: number | null;
  refunded: number;
  customers: number;
};

export type OverviewQuery = z.infer<typeof overviewQuery>;
export type TransactionsQuery = z.infer<typeof transactionsQuery>;
export type TransactionFilters = z.infer<typeof transactionsExportQuery>;
export type RefundsQuery = z.infer<typeof refundsQuery>;
export type CustomersQuery = z.infer<typeof customersQuery>;

export type Overview = {
  currency: string;
  /** Every currency this merchant has used. Amounts are never added across them. */
  currencies: string[];
  volume: number;
  successful: number;
  failed: number;
  pending: number;
  refunded: number;
  /** Successful out of successful and failed, 0 to 1. Null when there are none. */
  successRate: number | null;
  days: { date: string; volume: number; successful: number; refunded: number }[];
  methods: { method: PaymentBody['method']; volume: number; successful: number }[];
};

type CustomerRef = { id: string; name: string | null; email: string };

export type TransactionRow = PaymentBody & {
  customer: CustomerRef | null;
  description: string | null;
};

export type TransactionDetail = TransactionRow & {
  instrument: string;
  providerReference: string | null;
  order: OrderBody;
  history: { from: string | null; to: PaymentBody['status']; cause: string; at: string }[];
  refunds: RefundBody[];
  dispute: DisputeBody | null;
  ledger: {
    id: string;
    kind: string;
    at: string;
    entries: { account: string; direction: 'DEBIT' | 'CREDIT'; amount: number }[];
  }[];
};

export type RefundRow = RefundBody & { customer: CustomerRef | null };

export type CustomerRow = CustomerRef & {
  phone: string | null;
  payments: number;
  paid: { currency: string; amount: number }[];
  createdAt: string;
};

export type Page<T> = { items: T[]; nextCursor: string | null };
