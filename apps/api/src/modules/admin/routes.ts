import {
  adminMerchantsQuery,
  auditLogsQuery,
  disputesQuery,
  openDisputeInput,
  overviewQuery,
  resolveDisputeInput,
  resolveRiskFlagInput,
  riskFlagsQuery,
  suspendInput,
  type SystemHealth,
} from '@forgepay/contracts';
import {
  getMerchantForAdmin,
  getPlatformOverview,
  getWorkload,
  listAllDisputes,
  listAuditLogs,
  listMerchants,
  listRiskFlags,
  openDispute,
  presentDispute,
  resolveDispute,
  resolveRiskFlag,
} from '@forgepay/engine';
import { Router } from 'express';
import type { Deps } from '../../deps.ts';
import { writeAudit } from '../../lib/audit.ts';
import { ApiError } from '../../lib/errors.ts';
import { getAuth, requireAdmin, requireSession } from '../../middleware/session.ts';

/** Everything here sees all merchants. Every change is written to the audit log. */
export function adminRoutes(deps: Deps): Router {
  const { db, engine, redis, monitor } = deps;
  const router = Router();
  router.use(requireSession(deps), requireAdmin);

  router.get('/overview', async (req, res) => {
    res.json({ data: await getPlatformOverview(engine, overviewQuery.parse(req.query)) });
  });

  // -------------------------------------------------------------- Merchants

  router.get('/merchants', async (req, res) => {
    res.json({ data: await listMerchants(engine, adminMerchantsQuery.parse(req.query)) });
  });

  router.get('/merchants/:id', async (req, res) => {
    res.json({ data: await getMerchantForAdmin(engine, req.params.id) });
  });

  /** Suspending stops payments, API keys and changes. Nothing is deleted. */
  router.post('/merchants/:id/suspend', async (req, res) => {
    const { reason } = suspendInput.parse(req.body);
    const { id } = req.params;
    await db.$transaction(async (tx) => {
      const { count } = await tx.merchant.updateMany({
        where: { id, status: 'ACTIVE' },
        data: { status: 'SUSPENDED', suspendedAt: new Date(), suspensionReason: reason },
      });
      if (count === 0) return;
      await writeAudit(tx, req, {
        action: 'merchant.suspended',
        actorId: getAuth(req).user.id,
        merchantId: id,
        metadata: { reason },
      });
    });
    res.json({ data: await getMerchantForAdmin(engine, id) });
  });

  router.post('/merchants/:id/reactivate', async (req, res) => {
    const { id } = req.params;
    await db.$transaction(async (tx) => {
      const { count } = await tx.merchant.updateMany({
        where: { id, status: 'SUSPENDED' },
        data: { status: 'ACTIVE', suspendedAt: null, suspensionReason: null },
      });
      if (count === 0) return;
      await writeAudit(tx, req, {
        action: 'merchant.reactivated',
        actorId: getAuth(req).user.id,
        merchantId: id,
      });
    });
    res.json({ data: await getMerchantForAdmin(engine, id) });
  });

  // --------------------------------------------------------------- Disputes

  router.get('/disputes', async (req, res) => {
    res.json({ data: await listAllDisputes(engine, disputesQuery.parse(req.query)) });
  });

  /** Plays the part of the customer's bank, which would open these for real. */
  router.post('/disputes', async (req, res) => {
    const { paymentId, ...input } = openDisputeInput.parse(req.body);
    const payment = await db.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new ApiError('NOT_FOUND', 'There is no payment with that ID.');
    const { merchantId, mode } = payment;
    const dispute = presentDispute(
      await openDispute(engine, { merchantId, mode }, paymentId, input),
    );
    await writeAudit(db, req, {
      action: 'dispute.opened',
      actorId: getAuth(req).user.id,
      merchantId,
      targetType: 'dispute',
      targetId: dispute.id,
      metadata: { paymentId, amount: dispute.amount, reason: dispute.reason },
    });
    res.status(201).json({ data: dispute });
  });

  router.post('/disputes/:id/resolve', async (req, res) => {
    const { outcome } = resolveDisputeInput.parse(req.body);
    const dispute = await resolveDispute(engine, req.params.id, outcome);
    await writeAudit(db, req, {
      action: outcome === 'WON' ? 'dispute.won' : 'dispute.lost',
      actorId: getAuth(req).user.id,
      merchantId: dispute.merchantId,
      targetType: 'dispute',
      targetId: dispute.id,
      metadata: { paymentId: dispute.paymentId, amount: Number(dispute.amount) },
    });
    res.json({ data: presentDispute(dispute) });
  });

  // ------------------------------------------------------------- Risk flags

  router.get('/risk-flags', async (req, res) => {
    res.json({ data: await listRiskFlags(engine, riskFlagsQuery.parse(req.query)) });
  });

  router.post('/risk-flags/:id/resolve', async (req, res) => {
    const { outcome, note } = resolveRiskFlagInput.parse(req.body);
    const flag = await resolveRiskFlag(engine, req.params.id, outcome, note);
    await writeAudit(db, req, {
      action: outcome === 'CLEARED' ? 'risk_flag.cleared' : 'risk_flag.confirmed',
      actorId: getAuth(req).user.id,
      merchantId: flag.merchantId,
      targetType: 'risk_flag',
      targetId: flag.id,
      metadata: { rule: flag.rule, note },
    });
    res.json({ data: { id: flag.id, status: flag.status, note: flag.note } });
  });

  // ------------------------------------------------- Audit log and health

  router.get('/audit-logs', async (req, res) => {
    res.json({ data: await listAuditLogs(engine, auditLogsQuery.parse(req.query)) });
  });

  router.get('/health', async (req, res) => {
    const time = async (name: string, ask: () => Promise<unknown>) => {
      const started = performance.now();
      try {
        await ask();
        return { ok: true, ms: Math.round(performance.now() - started) };
      } catch (err) {
        req.log.error({ err }, `${name} is not reachable`);
        return { ok: false, ms: null };
      }
    };
    const [database, cache, workload] = await Promise.all([
      time('PostgreSQL', () => db.$queryRaw`SELECT 1`),
      time('Redis', () => redis.ping()),
      getWorkload(engine),
    ]);
    // Without Redis the queues cannot be read, but the page should still open.
    const jobs = cache.ok ? await monitor.read().catch(() => null) : null;
    const data: SystemHealth = {
      checkedAt: new Date().toISOString(),
      database,
      redis: cache,
      workerLastSeen: jobs?.workerLastSeen ?? null,
      queues: jobs?.queues ?? null,
      ...workload,
    };
    res.json({ data });
  });

  /** Compares every payment with the ledger and the provider, in the background. */
  router.post('/reconciliation', async (req, res) => {
    await monitor.requestReconciliation();
    await writeAudit(db, req, {
      action: 'reconciliation.requested',
      actorId: getAuth(req).user.id,
    });
    res.status(202).json({ data: { requested: true } });
  });

  return router;
}
