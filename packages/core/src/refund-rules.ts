export type RefundTotals = {
  capturedAmount: bigint;
  refundedAmount: bigint;
  refundPendingAmount: bigint;
  disputedAmount: bigint;
};

/** What can still be refunded. Refunds in progress and disputes are spoken for. */
export const refundableAmount = (p: RefundTotals) =>
  p.capturedAmount - p.refundedAmount - p.refundPendingAmount - p.disputedAmount;

export const statusAfterRefund = (capturedAmount: bigint, refundedAmount: bigint) =>
  refundedAmount === capturedAmount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
