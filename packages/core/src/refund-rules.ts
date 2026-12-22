export type RefundTotals = {
  capturedAmount: bigint;
  refundedAmount: bigint;
  refundPendingAmount: bigint;
};

/** What can still be refunded. Refunds in progress are already spoken for. */
export const refundableAmount = (p: RefundTotals) =>
  p.capturedAmount - p.refundedAmount - p.refundPendingAmount;

export const statusAfterRefund = (capturedAmount: bigint, refundedAmount: bigint) =>
  refundedAmount === capturedAmount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
