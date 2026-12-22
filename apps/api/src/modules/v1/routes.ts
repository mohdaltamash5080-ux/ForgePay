import {
  createCheckoutSessionInput,
  createOrderInput,
  createRefundInput,
  listPaymentsQuery,
  type CheckoutSessionBody,
  type PaymentDetailBody,
} from '@forgepay/contracts';
import {
  createCheckoutSession,
  createOrder,
  createRefund,
  getOrder,
  getPayment,
  getRefund,
  listPayments,
  presentCheckoutSession,
  presentOrder,
  presentPayment,
  presentRefund,
} from '@forgepay/engine';
import { Router } from 'express';
import type { Deps } from '../../deps.ts';
import { checkoutUrl, createCheckoutToken, hashToken } from '../../lib/crypto.ts';
import { respondOnce } from '../../lib/idempotency.ts';
import { getApiKey, requireApiKey, requireScope } from '../../middleware/api-key.ts';

/** The public API for merchants' servers. */
export function v1Routes(deps: Deps): Router {
  const { engine, config } = deps;
  const router = Router();
  router.use(requireApiKey(deps));

  router.post('/orders', requireScope('orders:write'), async (req, res) => {
    const input = createOrderInput.parse(req.body);
    const { scope } = getApiKey(req);
    await respondOnce(deps, scope, req, res, {
      kind: 'order',
      create: async (id) => presentOrder(await createOrder(engine, scope, id, input)),
    });
  });

  router.get('/orders/:id', requireScope('orders:read'), async (req, res) => {
    const order = await getOrder(engine, getApiKey(req).scope, String(req.params.id));
    res.json({ data: presentOrder(order) });
  });

  router.post('/checkout/sessions', requireScope('orders:write'), async (req, res) => {
    const input = createCheckoutSessionInput.parse(req.body);
    const { scope } = getApiKey(req);
    const token = (id: string) => createCheckoutToken(config.APP_SECRET, id);
    await respondOnce<CheckoutSessionBody>(deps, scope, req, res, {
      kind: 'checkoutSession',
      create: async (id) =>
        presentCheckoutSession(
          await createCheckoutSession(engine, scope, id, hashToken(token(id)), input),
        ),
      decorate: (body) => ({ ...body, url: checkoutUrl(config, body.id) }),
    });
  });

  router.get('/payments', requireScope('payments:read'), async (req, res) => {
    const query = listPaymentsQuery.parse(req.query);
    const { items, nextCursor } = await listPayments(engine, getApiKey(req).scope, query);
    res.json({ data: items.map(presentPayment), nextCursor });
  });

  router.get('/payments/:id', requireScope('payments:read'), async (req, res) => {
    const payment = await getPayment(engine, getApiKey(req).scope, String(req.params.id));
    const data: PaymentDetailBody = {
      ...presentPayment(payment),
      history: payment.statusChanges.map((change) => ({
        from: change.fromStatus,
        to: change.toStatus,
        cause: change.cause,
        at: change.createdAt.toISOString(),
      })),
      refunds: payment.refunds.map(presentRefund),
    };
    res.json({ data });
  });

  router.post('/refunds', requireScope('refunds:write'), async (req, res) => {
    const input = createRefundInput.parse(req.body);
    const { scope } = getApiKey(req);
    await respondOnce(deps, scope, req, res, {
      kind: 'refund',
      create: async (id) => presentRefund(await createRefund(engine, scope, id, input)),
    });
  });

  router.get('/refunds/:id', requireScope('refunds:read'), async (req, res) => {
    const refund = await getRefund(engine, getApiKey(req).scope, String(req.params.id));
    res.json({ data: presentRefund(refund) });
  });

  return router;
}
