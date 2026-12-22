import { z } from 'zod';
import type { Overview } from './dashboard.ts';

// What platform administrators ask for and receive.

const cursorPage = {
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().max(200).optional(),
};
const search = z.string().trim().max(100).optional();
const reason = (message: string) => z.string().trim().min(1, message).max(300);

// --------------------------------------------------------------- Merchants

export const adminMerchantsQuery = z.strictObject({
  q: search,
  status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
  ...cursorPage,
});
export type AdminMerchantsQuery = z.infer<typeof adminMerchantsQuery>;

export const suspendInput = z.strictObject({ reason: reason('Say why, so others understand') });

export type AdminMerchantRow = {
  id: string;
  name: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
  /** Successful payments of the last 30 days. */
  payments: number;
  volume: { currency: string; amount: number }[];
  openDisputes: number;
  openRiskFlags: number;
};
export type AdminMerchantDetail = AdminMerchantRow & {
  suspendedAt: string | null;
  suspensionReason: string | null;
  members: { id: string; name: string; email: string; role: 'OWNER' | 'MEMBER' }[];
  balances: { currency: string; amount: number }[];
  apiKeys: number;
  webhooks: number;
};

// ---------------------------------------------------------------- Platform

export type AdminOverview = Overview & {
  merchants: { active: number; suspended: number };
  openDisputes: number;
  openRiskFlags: number;
  topMerchants: { id: string; name: string; volume: number; payments: number }[];
};

// ---------------------------------------------------------------- Disputes

export const DISPUTE_REASONS = [
  'NOT_RECOGNISED',
  'NOT_RECEIVED',
  'NOT_AS_DESCRIBED',
  'CHARGED_TWICE',
] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export const openDisputeInput = z.strictObject({
  paymentId: z.string().trim().min(1, 'Enter a payment ID').max(64),
  reason: z.enum(DISPUTE_REASONS),
  /** Leave out to dispute everything that has not been refunded. */
  amount: z.number().int().positive().max(10_000_000_000).optional(),
});
export type OpenDisputeInput = z.infer<typeof openDisputeInput>;
export const resolveDisputeInput = z.strictObject({ outcome: z.enum(['WON', 'LOST']) });
export const disputesQuery = z.strictObject({
  status: z.enum(['OPEN', 'WON', 'LOST']).optional(),
  ...cursorPage,
});
export type DisputesQuery = z.infer<typeof disputesQuery>;

export type DisputeBody = {
  id: string;
  paymentId: string;
  amount: number;
  currency: string;
  reason: DisputeReason;
  /** WON: the merchant keeps the money. LOST: it goes back to the customer. */
  status: 'OPEN' | 'WON' | 'LOST';
  createdAt: string;
  resolvedAt: string | null;
};
export type MerchantRef = { merchant: { id: string; name: string } };
export type AdminDisputeRow = DisputeBody & MerchantRef;

// -------------------------------------------------------------- Risk flags

export const RISK_RULES = ['MANY_FAILURES', 'LARGE_PAYMENT', 'MANY_REFUNDS'] as const;
export type RiskRule = (typeof RISK_RULES)[number];

export const riskFlagsQuery = z.strictObject({
  status: z.enum(['OPEN', 'CLEARED', 'CONFIRMED']).optional(),
  ...cursorPage,
});
export type RiskFlagsQuery = z.infer<typeof riskFlagsQuery>;
export const resolveRiskFlagInput = z.strictObject({
  outcome: z.enum(['CLEARED', 'CONFIRMED']),
  note: reason('Say what you found'),
});
export type AdminRiskFlagRow = MerchantRef & {
  id: string;
  rule: RiskRule;
  detail: string;
  paymentId: string | null;
  status: 'OPEN' | 'CLEARED' | 'CONFIRMED';
  note: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

// --------------------------------------------------------------- Audit log

export const auditLogsQuery = z.strictObject({
  /** The start of an action, such as "auth" or "webhook.created". */
  action: z
    .string()
    .regex(/^[a-z_.]{1,60}$/)
    .optional(),
  /** A person's email, or the ID of a person, business or changed record. */
  q: search,
  ...cursorPage,
});
export type AuditLogsQuery = z.infer<typeof auditLogsQuery>;
export type AuditLogRow = {
  id: string;
  action: string;
  actor: { id: string; name: string; email: string } | null;
  merchant: { id: string; name: string } | null;
  targetType: string | null;
  targetId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

// ------------------------------------------------------------------ Health

export type QueueCounts = { waiting: number; active: number; delayed: number; failed: number };
export type SystemHealth = {
  checkedAt: string;
  database: { ok: boolean; ms: number | null };
  redis: { ok: boolean; ms: number | null };
  /** When a worker last finished its regular round. Null if never or unknown. */
  workerLastSeen: string | null;
  queues: Record<string, QueueCounts> | null;
  webhooks: { waiting: number; overdue: number; gaveUpLastDay: number };
  pendingPayments: number;
  reconciliation: {
    lastRunAt: string | null;
    lastStatus: 'RUNNING' | 'CLEAN' | 'ISSUES_FOUND' | 'FAILED' | null;
    openIssues: (MerchantRef & {
      id: string;
      kind: string;
      paymentId: string | null;
      expected: number | null;
      actual: number | null;
      createdAt: string;
    })[];
  };
};
