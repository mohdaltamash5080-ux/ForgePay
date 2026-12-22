export const PAYMENT_STATUSES = [
  'PENDING',
  'AUTHORISED',
  'CAPTURED',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Where a payment may go next. Anything not listed is refused. */
const NEXT: Record<PaymentStatus, readonly PaymentStatus[]> = {
  PENDING: ['AUTHORISED', 'FAILED', 'EXPIRED', 'CANCELLED'],
  AUTHORISED: ['CAPTURED', 'EXPIRED', 'CANCELLED'],
  CAPTURED: ['PARTIALLY_REFUNDED', 'REFUNDED'],
  PARTIALLY_REFUNDED: ['PARTIALLY_REFUNDED', 'REFUNDED'],
  FAILED: [],
  EXPIRED: [],
  CANCELLED: [],
  REFUNDED: [],
};

export class InvalidTransitionError extends Error {
  override name = 'InvalidTransitionError';
}

export const canTransition = (from: PaymentStatus, to: PaymentStatus) => NEXT[from].includes(to);

export function assertTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidTransitionError(`A payment cannot go from ${from} to ${to}`);
  }
}
