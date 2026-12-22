import {
  createCheckoutSessionInput,
  createOrderInput,
  createPaymentLinkInput,
  createRefundInput,
  createWebhookInput,
  listPaymentsQuery,
  listQuery,
  type CheckoutConfigBody,
  type CheckoutSessionBody,
  type PaymentDetailBody,
  type WebhookBody,
} from '@forgepay/contracts';
import { createOpenApi } from '@forgepay/contracts/openapi';
import {
  createCheckoutSession,
  createOrder,
  createPaymentLink,
  createRefund,
  getOrder,
  getPayment,
  getPaymentLink,
  getRefund,
  listPaymentLinks,
  listPayments,
  presentCheckoutSession,
  presentOrder,
  presentPayment,
  presentRefund,
  type PaymentLinkView,
} from '@forgepay/engine';
import cors from 'cors';
import { Router } from 'express';
import type { Deps } from '../../deps.ts';
import { checkoutUrl, createCheckoutToken, hashToken } from '../../lib/crypto.ts';
import { writeAudit } from '../../lib/audit.ts';
import { respondOnce } from '../../lib/idempotency.ts';
import { getApiKey, requireApiKey, requireScope } from '../../middleware/api-key.ts';
import { withLinkUrl } from '../developers/payment-links.ts';

/** The public API for merchants' servers. */
export function v1Routes(deps: Deps): Router {
  const { engine, config, webhooks } = deps;
  const router = Router();

  const description = createOpenApi(`${config.WEB_ORIGIN}/api/v1`);
  router.get('/openapi.json', cors(), (_req, res) => {
    res.json(description);
  });

  // The one route for web pages, so other sites may call it. It takes a public
  // key and answers only with what every customer at the checkout can see.
  const configPath = '/checkout/config';
  router.options(configPath, cors());
  router.get(configPath, cors(), requireApiKey(deps, 'PUBLIC'), async (req, res) => {
    const { merchantId, mode } = getApiKey(req).scope;
    const merchant = await deps.db.merchant.findUniqueOrThrow({ where: { id: merchantId } });
    const data: CheckoutConfigBody = {
      object: 'checkout_config',
      mode,
      merchantName: merchant.name,
      brandColor: merchant.brandColor,
      currency: merchant.defaultCurrency,
      paymentMethods: [...new Set(engine.providers.SANDBOX.instruments.map((i) => i.method))],
    };
    res.json({ data });
  });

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

  router.post('/payment-links', requireScope('payment_links:write'), async (req, res) => {
    const input = createPaymentLinkInput.parse(req.body);
    const { key, scope } = getApiKey(req);
    await respondOnce<PaymentLinkView>(deps, scope, req, res, {
      kind: 'paymentLink',
      create: async (id) => {
        const link = await createPaymentLink(engine, scope, id, input);
        await writeAudit(deps.db, req, {
          action: 'payment_link.created',
          merchantId: scope.merchantId,
          targetType: 'payment_link',
          targetId: id,
          metadata: { apiKeyId: key.id, title: link.title, amount: link.amount },
        });
        return link;
      },
      decorate: (link) => withLinkUrl(config, link),
    });
  });

  router.get('/payment-links', requireScope('payment_links:read'), async (req, res) => {
    const query = listQuery.parse(req.query);
    const { items, nextCursor } = await listPaymentLinks(engine, getApiKey(req).scope, query);
    res.json({ data: items.map((link) => withLinkUrl(config, link)), nextCursor });
  });

  router.get('/payment-links/:id', requireScope('payment_links:read'), async (req, res) => {
    const link = await getPaymentLink(engine, getApiKey(req).scope, String(req.params.id));
    res.json({ data: withLinkUrl(config, link) });
  });

  router.post('/webhooks', requireScope('webhooks:write'), async (req, res) => {
    const input = createWebhookInput.parse(req.body);
    const { key, scope } = getApiKey(req);
    await respondOnce<WebhookBody>(deps, scope, req, res, {
      kind: 'webhookEndpoint',
      create: async (id) => {
        const webhook = await webhooks.create(scope, id, input);
        await writeAudit(deps.db, req, {
          action: 'webhook.created',
          merchantId: scope.merchantId,
          targetType: 'webhook',
          targetId: id,
          metadata: { apiKeyId: key.id, url: webhook.url, events: webhook.events },
        });
        return webhook;
      },
      decorate: async (body) => ({ ...body, secret: await webhooks.revealSecret(scope, body.id) }),
    });
  });

  router.get('/webhooks', requireScope('webhooks:read'), async (req, res) => {
    const { items, nextCursor } = await webhooks.list(
      getApiKey(req).scope,
      listQuery.parse(req.query),
    );
    res.json({ data: items, nextCursor });
  });

  return router;
}
