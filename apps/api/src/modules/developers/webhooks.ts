import {
  createWebhookInput,
  deliveriesQuery,
  listQuery,
  updateWebhookInput,
  type NewWebhookBody,
} from '@forgepay/contracts';
import { newId } from '@forgepay/db';
import type { TenantScope } from '@forgepay/engine';
import { Router, type Request } from 'express';
import type { Deps } from '../../deps.ts';
import { writeAudit } from '../../lib/audit.ts';
import { enforceRateLimit } from '../../lib/rate-limit.ts';
import { getMerchant, requireMerchant } from '../../middleware/merchant.ts';
import { getAuth } from '../../middleware/session.ts';

const MANUAL_SENDS = { name: 'webhook-manual', max: 60, windowSeconds: 60 };

/** Under /merchants/:merchantId/webhooks. Members can look; only owners change them. */
export function webhookRoutes(deps: Deps): Router {
  const { webhooks } = deps;
  const router = Router({ mergeParams: true });
  const ownerOnly = requireMerchant(deps, ['OWNER']);
  const scopeOf = (req: Request): TenantScope => ({
    merchantId: getMerchant(req).merchant.id,
    mode: 'TEST',
  });
  const audit = (req: Request, action: string, targetId: string, metadata = {}) =>
    writeAudit(deps.db, req, {
      action,
      actorId: getAuth(req).user.id,
      merchantId: getMerchant(req).merchant.id,
      targetType: 'webhook',
      targetId,
      metadata,
    });

  router.get('/', async (req, res) => {
    res.json({ data: await webhooks.list(scopeOf(req), listQuery.parse(req.query)) });
  });

  router.post('/', ownerOnly, async (req, res) => {
    const input = createWebhookInput.parse(req.body);
    const scope = scopeOf(req);
    const webhook = await webhooks.create(scope, newId('webhookEndpoint'), input);
    await audit(req, 'webhook.created', webhook.id, { url: webhook.url, events: webhook.events });
    const body: NewWebhookBody = {
      ...webhook,
      secret: await webhooks.revealSecret(scope, webhook.id),
    };
    res.status(201).json({ data: body });
  });

  router.get('/:webhookId', async (req, res) => {
    res.json({ data: await webhooks.get(scopeOf(req), String(req.params.webhookId)) });
  });

  router.patch('/:webhookId', ownerOnly, async (req, res) => {
    const input = updateWebhookInput.parse(req.body);
    const webhook = await webhooks.update(scopeOf(req), String(req.params.webhookId), input);
    const { url, events, enabled } = webhook;
    await audit(req, 'webhook.updated', webhook.id, { url, events, enabled });
    res.json({ data: webhook });
  });

  router.post('/:webhookId/rotate-secret', ownerOnly, async (req, res) => {
    const id = String(req.params.webhookId);
    const secret = await webhooks.rotateSecret(scopeOf(req), id);
    await audit(req, 'webhook.secret_rotated', id);
    res.status(201).json({ data: { secret } });
  });

  router.post('/:webhookId/test', ownerOnly, async (req, res) => {
    await enforceRateLimit(deps, MANUAL_SENDS, getMerchant(req).merchant.id);
    const id = String(req.params.webhookId);
    res.status(201).json({ data: await webhooks.sendTest(scopeOf(req), id) });
  });

  router.get('/:webhookId/deliveries', async (req, res) => {
    const query = deliveriesQuery.parse(req.query);
    const id = String(req.params.webhookId);
    res.json({ data: await webhooks.listDeliveries(scopeOf(req), id, query) });
  });

  return router;
}

/** Under /merchants/:merchantId/webhook-deliveries. */
export function deliveryRoutes(deps: Deps): Router {
  const { webhooks } = deps;
  const router = Router({ mergeParams: true });
  const scopeOf = (req: Request): TenantScope => ({
    merchantId: getMerchant(req).merchant.id,
    mode: 'TEST',
  });

  router.get('/:deliveryId', async (req, res) => {
    res.json({ data: await webhooks.getDelivery(scopeOf(req), String(req.params.deliveryId)) });
  });

  router.post('/:deliveryId/resend', requireMerchant(deps, ['OWNER']), async (req, res) => {
    await enforceRateLimit(deps, MANUAL_SENDS, getMerchant(req).merchant.id);
    const id = String(req.params.deliveryId);
    const delivery = await webhooks.resend(scopeOf(req), id);
    await writeAudit(deps.db, req, {
      action: 'webhook.resent',
      actorId: getAuth(req).user.id,
      merchantId: getMerchant(req).merchant.id,
      targetType: 'webhook_event',
      targetId: delivery.eventId,
    });
    res.status(201).json({ data: delivery });
  });

  return router;
}
