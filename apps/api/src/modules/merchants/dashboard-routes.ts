import {
  analyticsQuery,
  customersQuery,
  dashboardRefundInput,
  overviewQuery,
  refundsQuery,
  testCheckoutInput,
  transactionsExportQuery,
  transactionsQuery,
  type RefundBody,
} from '@forgepay/contracts';
import { newId } from '@forgepay/db';
import {
  createCheckoutSession,
  createOrder,
  createRefund,
  exportTransactions,
  getAnalytics,
  getOverview,
  getTransaction,
  listCustomers,
  listRefunds,
  listTransactions,
  presentRefund,
  type TenantScope,
} from '@forgepay/engine';
import { Router, type Request } from 'express';
import type { Deps } from '../../deps.ts';
import { writeAudit } from '../../lib/audit.ts';
import { checkoutUrl, createCheckoutToken, hashToken } from '../../lib/crypto.ts';
import { csvRow } from '../../lib/csv.ts';
import { respondOnce } from '../../lib/idempotency.ts';
import { getMerchant, requireMerchant } from '../../middleware/merchant.ts';
import { getAuth } from '../../middleware/session.ts';
import { apiKeyRoutes } from '../developers/api-keys.ts';
import { paymentLinkRoutes } from '../developers/payment-links.ts';
import { deliveryRoutes, webhookRoutes } from '../developers/webhooks.ts';

const MAX_EXPORT_ROWS = 100_000;

/** Everything here is limited to the merchant in the URL, in test mode. */
export function dashboardRoutes(deps: Deps): Router {
  const { engine, db, config } = deps;
  const router = Router({ mergeParams: true });
  router.use(requireMerchant(deps));
  const scopeOf = (req: Request): TenantScope => ({
    merchantId: getMerchant(req).merchant.id,
    mode: 'TEST',
  });

  router.get('/overview', async (req, res) => {
    const query = overviewQuery.parse(req.query);
    res.json({ data: await getOverview(engine, scopeOf(req), query) });
  });

  router.get('/analytics', async (req, res) => {
    const query = analyticsQuery.parse(req.query);
    res.json({ data: await getAnalytics(engine, scopeOf(req), query) });
  });

  router.get('/payments', async (req, res) => {
    const query = transactionsQuery.parse(req.query);
    res.json({ data: await listTransactions(engine, scopeOf(req), query) });
  });

  router.get('/payments.csv', async (req, res) => {
    const filters = transactionsExportQuery.parse(req.query);
    let rows = 0;
    // Fetch the first batch before answering, so an error can still be reported.
    const batches = exportTransactions(engine, scopeOf(req), filters);
    let batch = await batches.next();
    res.type('text/csv').attachment('forgepay-transactions.csv');
    res.write(
      `\uFEFF${csvRow(['Payment ID', 'Order ID', 'Created (UTC)', 'Status', 'Method', 'Currency', 'Amount', 'Refunded', 'Customer name', 'Customer email', 'Description', 'Failure'])}`,
    );
    while (!batch.done && rows < MAX_EXPORT_ROWS && !res.destroyed) {
      for (const p of batch.value) {
        res.write(
          csvRow([
            p.id,
            p.orderId,
            p.createdAt,
            p.status,
            p.method,
            p.currency,
            (p.amount / 100).toFixed(2),
            (p.refundedAmount / 100).toFixed(2),
            p.customer?.name ?? null,
            p.customer?.email ?? null,
            p.description,
            p.failure?.message ?? null,
          ]),
        );
      }
      rows += batch.value.length;
      batch = await batches.next();
    }
    res.end();
  });

  router.get('/payments/:paymentId', async (req, res) => {
    const id = String(req.params.paymentId);
    res.json({ data: await getTransaction(engine, scopeOf(req), id) });
  });

  router.post('/payments/:paymentId/refunds', async (req, res) => {
    const input = dashboardRefundInput.parse(req.body);
    const paymentId = String(req.params.paymentId);
    const scope = scopeOf(req);
    await respondOnce<RefundBody>(deps, scope, req, res, {
      kind: 'refund',
      create: async (id) => {
        const refund = await createRefund(engine, scope, id, { paymentId, ...input });
        await writeAudit(db, req, {
          action: 'refund.requested',
          actorId: getAuth(req).user.id,
          merchantId: scope.merchantId,
          targetType: 'refund',
          targetId: refund.id,
          metadata: { paymentId, amount: Number(refund.amount), status: refund.status },
        });
        return presentRefund(refund);
      },
    });
  });

  router.get('/refunds', async (req, res) => {
    res.json({ data: await listRefunds(engine, scopeOf(req), refundsQuery.parse(req.query)) });
  });

  router.get('/customers', async (req, res) => {
    res.json({ data: await listCustomers(engine, scopeOf(req), customersQuery.parse(req.query)) });
  });

  /** Opens a sandbox checkout from the dashboard, for trying things without code. */
  router.post('/test-checkouts', async (req, res) => {
    const { amount, description } = testCheckoutInput.parse(req.body);
    const { merchant } = getMerchant(req);
    const { user } = getAuth(req);
    const scope = scopeOf(req);
    const order = await createOrder(engine, scope, newId('order'), {
      amount,
      currency: merchant.defaultCurrency as 'INR',
      description: description ?? 'Test order',
      customer: { email: user.email, name: user.name },
      metadata: { source: 'dashboard' },
    });
    const sessionId = newId('checkoutSession');
    const token = createCheckoutToken(config.APP_SECRET, sessionId);
    await createCheckoutSession(engine, scope, sessionId, hashToken(token), {
      orderId: order.id,
    });
    res.status(201).json({ data: { orderId: order.id, url: checkoutUrl(config, sessionId) } });
  });

  router.use('/api-keys', apiKeyRoutes(deps));
  router.use('/webhooks', webhookRoutes(deps));
  router.use('/webhook-deliveries', deliveryRoutes(deps));
  router.use('/payment-links', paymentLinkRoutes(deps));
  return router;
}
