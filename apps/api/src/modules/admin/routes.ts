import { pageQuery } from '@forgepay/contracts';
import { Router } from 'express';
import type { Deps } from '../../deps.ts';
import { requireAdmin, requireSession } from '../../middleware/session.ts';

/** Read-only for now. Suspension, disputes and risk flags arrive in Phase 7. */
export function adminRoutes(deps: Deps): Router {
  const router = Router();
  router.use(requireSession(deps), requireAdmin);

  router.get('/merchants', async (req, res) => {
    const { limit, cursor } = pageQuery.parse(req.query);
    const rows = await deps.db.merchant.findMany({
      select: { id: true, name: true, status: true, createdAt: true },
      where: cursor ? { id: { lt: cursor } } : {},
      orderBy: { id: 'desc' },
      take: limit + 1, // one extra row tells us whether there is a next page
    });
    const data = rows.slice(0, limit);
    res.json({ data, nextCursor: rows.length > limit ? data.at(-1)!.id : null });
  });

  return router;
}
