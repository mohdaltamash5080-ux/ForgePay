import {
  createPaymentLinkInput,
  listQuery,
  updatePaymentLinkInput,
  type PaymentLinkBody,
} from '@forgepay/contracts';
import { newId } from '@forgepay/db';
import {
  createPaymentLink,
  listPaymentLinks,
  setPaymentLinkEnabled,
  type PaymentLinkView,
  type TenantScope,
} from '@forgepay/engine';
import { Router, type Request } from 'express';
import type { Deps } from '../../deps.ts';
import { writeAudit } from '../../lib/audit.ts';
import { getMerchant } from '../../middleware/merchant.ts';
import { getAuth } from '../../middleware/session.ts';

export const withLinkUrl = (
  { WEB_ORIGIN }: { WEB_ORIGIN: string },
  { slug, ...link }: PaymentLinkView,
): PaymentLinkBody => ({ ...link, url: `${WEB_ORIGIN}/pay/${slug}` });

/** Under /merchants/:merchantId/payment-links. */
export function paymentLinkRoutes(deps: Deps): Router {
  const { engine, config } = deps;
  const router = Router({ mergeParams: true });
  const scopeOf = (req: Request): TenantScope => ({
    merchantId: getMerchant(req).merchant.id,
    mode: 'TEST',
  });
  const audit = (req: Request, action: string, link: PaymentLinkBody) =>
    writeAudit(deps.db, req, {
      action,
      actorId: getAuth(req).user.id,
      merchantId: getMerchant(req).merchant.id,
      targetType: 'payment_link',
      targetId: link.id,
      metadata: { title: link.title, amount: link.amount, currency: link.currency },
    });

  router.get('/', async (req, res) => {
    const query = listQuery.parse(req.query);
    const { items, nextCursor } = await listPaymentLinks(engine, scopeOf(req), query);
    res.json({ data: { items: items.map((link) => withLinkUrl(config, link)), nextCursor } });
  });

  router.post('/', async (req, res) => {
    const input = createPaymentLinkInput.parse(req.body);
    const link = withLinkUrl(
      config,
      await createPaymentLink(engine, scopeOf(req), newId('paymentLink'), input),
    );
    await audit(req, 'payment_link.created', link);
    res.status(201).json({ data: link });
  });

  router.patch('/:linkId', async (req, res) => {
    const { enabled } = updatePaymentLinkInput.parse(req.body);
    const id = String(req.params.linkId);
    const link = withLinkUrl(
      config,
      await setPaymentLinkEnabled(engine, scopeOf(req), id, enabled),
    );
    await audit(req, enabled ? 'payment_link.enabled' : 'payment_link.disabled', link);
    res.json({ data: link });
  });

  return router;
}
