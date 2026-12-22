import type { PaymentMethod, Provider } from '@forgepay/db';

export type Money = { amount: bigint; currency: string };

export type ChargeRequest = Money & { paymentId: string; instrument: string };

/** What the provider says about a charge. This is the only source of success. */
export type ChargeResult = Money & {
  status: 'pending' | 'succeeded' | 'failed' | 'cancelled';
  reference: string;
  refundedAmount: bigint;
  failureCode?: string;
};

export type RefundRequest = { refundId: string; paymentId: string; amount: bigint };

export type RefundResult = {
  status: 'succeeded' | 'failed';
  reference: string;
  failureCode?: string;
};

export type Instrument = { id: string; method: PaymentMethod; label: string; description: string };

/**
 * What ForgePay needs from any payment company.
 *
 * charge, cancel and refund must be safe to repeat with the same ID: a network
 * failure can leave us unsure whether the first call arrived.
 */
export interface PaymentProvider {
  readonly id: Provider;
  readonly instruments: readonly Instrument[];
  /** Authorises and captures in one step. */
  charge(request: ChargeRequest): Promise<ChargeResult>;
  /** The provider's current view, or null if it never received the charge. */
  lookup(paymentId: string): Promise<ChargeResult | null>;
  /** Stops an unpaid charge for good. If it already succeeded, says so instead. */
  cancel(request: Money & { paymentId: string }): Promise<ChargeResult>;
  refund(request: RefundRequest): Promise<RefundResult>;
}

/** No answer in time. The charge may or may not have gone through. */
export class ProviderTimeoutError extends Error {
  override name = 'ProviderTimeoutError';
}

export class ProviderDisabledError extends Error {
  override name = 'ProviderDisabledError';
}
