import type { CheckoutSessionBody, OrderBody, PaymentBody, RefundBody } from '@forgepay/contracts';
import { refundableAmount } from '@forgepay/core';
import type { CheckoutSession, Order, Payment, Refund } from '@forgepay/db';

// Turns database rows into the shapes merchants see. Used for API answers and
// webhook events alike, so both always look the same.

const FAILURE_MESSAGES: Record<string, string> = {
  card_declined: 'The card was declined.',
  insufficient_funds: 'There is not enough money in the account.',
  bank_rejected: 'The bank rejected the payment.',
};

export const failureMessage = (code: string) =>
  FAILURE_MESSAGES[code] ?? 'The payment did not go through.';

export const presentOrder = (order: Order): OrderBody => ({
  id: order.id,
  object: 'order',
  mode: order.mode,
  amount: Number(order.amount),
  currency: order.currency,
  status: order.status,
  receipt: order.receipt,
  description: order.description,
  customerId: order.customerId,
  paymentLinkId: order.paymentLinkId,
  metadata: order.metadata as Record<string, string>,
  expiresAt: order.expiresAt.toISOString(),
  createdAt: order.createdAt.toISOString(),
});

export const presentPayment = (payment: Payment): PaymentBody => ({
  id: payment.id,
  object: 'payment',
  mode: payment.mode,
  orderId: payment.orderId,
  amount: Number(payment.amount),
  currency: payment.currency,
  status: payment.status,
  method: payment.method,
  capturedAmount: Number(payment.capturedAmount),
  refundedAmount: Number(payment.refundedAmount),
  refundableAmount: Number(refundableAmount(payment)),
  failure: payment.failureCode
    ? { code: payment.failureCode, message: payment.failureMessage ?? '' }
    : null,
  createdAt: payment.createdAt.toISOString(),
});

export const presentRefund = (refund: Refund): RefundBody => ({
  id: refund.id,
  object: 'refund',
  mode: refund.mode,
  paymentId: refund.paymentId,
  amount: Number(refund.amount),
  currency: refund.currency,
  status: refund.status,
  reason: refund.reason,
  failureCode: refund.failureCode,
  createdAt: refund.createdAt.toISOString(),
});

export const presentCheckoutSession = (session: CheckoutSession): CheckoutSessionBody => ({
  id: session.id,
  object: 'checkout_session',
  mode: session.mode,
  orderId: session.orderId,
  status: session.status,
  expiresAt: session.expiresAt.toISOString(),
});
