import type { CheckoutView } from '@forgepay/contracts';
import { EngineError, forScope, notFound, type Engine } from './context.ts';
import { cancelPayment, payOrder, resolvePayment } from './payments.ts';

// What a customer can do. They hold a secret checkout token, not an API key, and
// it opens exactly one order.

async function load(engine: Engine, tokenHash: string) {
  const session = await engine.db.checkoutSession.findUnique({
    where: { tokenHash },
    include: { merchant: true, order: { include: { customer: true } } },
  });
  if (!session) throw notFound('Checkout');
  const scope = { merchantId: session.merchantId, mode: session.mode };
  const payment = await forScope(engine, scope).payment.findFirst({
    where: { orderId: session.orderId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    include: { statusChanges: { where: { toStatus: 'CAPTURED' } } },
  });
  return { session, scope, payment };
}

export async function getCheckout(engine: Engine, tokenHash: string): Promise<CheckoutView> {
  let current = await load(engine, tokenHash);
  if (current.payment?.status === 'PENDING') {
    // The customer is waiting on this page, so ask the provider now.
    await resolvePayment(engine, current.scope, current.payment.id);
    current = await load(engine, tokenHash);
  }
  const { session, payment } = current;
  const { order, merchant } = session;
  const timeIsUp = session.status === 'OPEN' && session.expiresAt <= engine.clock();
  return {
    sandbox: true,
    merchantName: merchant.name,
    brandColor: merchant.brandColor,
    customer: order.customer && { name: order.customer.name, email: order.customer.email },
    status: timeIsUp ? 'EXPIRED' : session.status,
    order: {
      id: order.id,
      amount: Number(order.amount),
      currency: order.currency,
      description: order.description,
    },
    payment: payment && {
      id: payment.id,
      status: payment.status,
      method: payment.method,
      refundedAmount: Number(payment.refundedAmount),
      paidAt: payment.statusChanges[0]?.createdAt.toISOString() ?? null,
      failure: payment.failureCode
        ? { code: payment.failureCode, message: payment.failureMessage ?? '' }
        : null,
    },
    instruments: [...engine.providers.SANDBOX.instruments],
    successUrl: session.successUrl,
    cancelUrl: session.cancelUrl,
    expiresAt: session.expiresAt.toISOString(),
  };
}

export async function payCheckout(engine: Engine, tokenHash: string, instrument: string) {
  const { session, scope } = await load(engine, tokenHash);
  if (session.status !== 'OPEN' || session.expiresAt <= engine.clock()) {
    throw new EngineError('CHECKOUT_SESSION_CLOSED', 'This checkout is no longer open.');
  }
  if (session.merchant.status !== 'ACTIVE') {
    throw new EngineError('MERCHANT_SUSPENDED', 'This merchant cannot accept payments right now.');
  }
  return payOrder(engine, scope, session.orderId, instrument);
}

export async function cancelCheckoutPayment(engine: Engine, tokenHash: string) {
  const { scope, payment } = await load(engine, tokenHash);
  if (payment) await cancelPayment(engine, scope, payment.id);
}
