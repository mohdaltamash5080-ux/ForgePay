import { updateMerchantInput, type MerchantSettings } from '@forgepay/contracts';
import type { MemberRole, Merchant } from '@forgepay/db';
import { Router } from 'express';
import type { Deps } from '../../deps.ts';
import { writeAudit } from '../../lib/audit.ts';
import { ApiError } from '../../lib/errors.ts';
import { getMerchant, requireMerchant } from '../../middleware/merchant.ts';
import { getAuth, requireSession } from '../../middleware/session.ts';
import { dashboardRoutes } from './dashboard-routes.ts';

const settings = (merchant: Merchant, role: MemberRole): MerchantSettings => ({
  id: merchant.id,
  name: merchant.name,
  status: merchant.status,
  suspensionReason: merchant.suspensionReason,
  defaultCurrency: merchant.defaultCurrency,
  brandColor: merchant.brandColor,
  returnOrigins: merchant.returnOrigins,
  role,
});

export function merchantRoutes(deps: Deps): Router {
  const { db } = deps;
  const router = Router();
  router.use(requireSession(deps));

  router.get('/:merchantId', requireMerchant(deps), (req, res) => {
    const { merchant, role } = getMerchant(req);
    res.json({ data: settings(merchant, role) });
  });

  router.patch('/:merchantId', requireMerchant(deps, ['OWNER']), async (req, res) => {
    const { merchant, role } = getMerchant(req);
    // A visitor could otherwise send the next one's customers to a harmful website.
    if (merchant.shared) {
      throw new ApiError('FORBIDDEN', 'Many visitors share this demo, so its settings are fixed.');
    }
    const { name, brandColor, returnOrigins } = updateMerchantInput.parse(req.body);
    const input = {
      ...(name !== undefined && { name }),
      ...(brandColor !== undefined && { brandColor }),
      ...(returnOrigins && { returnOrigins: [...new Set(returnOrigins)] }),
    };
    const updated = await db.$transaction(async (tx) => {
      const result = await tx.merchant.update({ where: { id: merchant.id }, data: input });
      await writeAudit(tx, req, {
        action: 'merchant.updated',
        actorId: getAuth(req).user.id,
        merchantId: merchant.id,
        metadata: {
          from: Object.fromEntries(
            Object.keys(input).map((key) => [key, merchant[key as keyof typeof input]]),
          ),
          to: input,
        },
      });
      return result;
    });
    res.json({ data: settings(updated, role) });
  });

  router.use('/:merchantId', dashboardRoutes(deps));
  return router;
}
