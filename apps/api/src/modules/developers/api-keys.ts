import { createApiKeyInput, rotateApiKeyInput } from '@forgepay/contracts';
import type { ApiKeyRow, NewApiKey } from '@forgepay/contracts';
import { newApiSecret, newId, newPublicKey, type ApiKey } from '@forgepay/db';
import { forScope, inTransaction, type TenantScope } from '@forgepay/engine';
import { Router, type Request } from 'express';
import type { Deps } from '../../deps.ts';
import { writeAudit } from '../../lib/audit.ts';
import { hashToken } from '../../lib/crypto.ts';
import { ApiError } from '../../lib/errors.ts';
import { getMerchant, requireMerchant } from '../../middleware/merchant.ts';
import { getAuth } from '../../middleware/session.ts';

const MAX_WORKING_KEYS = 20;
const HOUR = 3_600_000;

const present = (key: ApiKey, now = new Date()): ApiKeyRow => ({
  id: key.id,
  kind: key.kind,
  name: key.name,
  display: key.prefix,
  scopes: key.scopes,
  status: key.revokedAt ? 'REVOKED' : key.expiresAt && key.expiresAt <= now ? 'EXPIRED' : 'ACTIVE',
  createdAt: key.createdAt.toISOString(),
  lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
  expiresAt: key.expiresAt?.toISOString() ?? null,
});

/** A new key. The text is returned once and only its hash is saved. */
function generate(kind: ApiKey['kind']) {
  const text = kind === 'SECRET' ? newApiSecret('test') : newPublicKey('test');
  return {
    text,
    data: {
      id: newId('apiKey'),
      kind,
      prefix: kind === 'SECRET' ? text.slice(0, 15) : text,
      keyHash: hashToken(text),
    },
  };
}

/** Under /merchants/:merchantId/api-keys. Members can look; only owners change keys. */
export function apiKeyRoutes(deps: Deps): Router {
  const { engine } = deps;
  const router = Router({ mergeParams: true });
  const ownerOnly = requireMerchant(deps, ['OWNER']);
  const scopeOf = (req: Request): TenantScope => ({
    merchantId: getMerchant(req).merchant.id,
    mode: 'TEST',
  });
  const audit = (req: Request, action: string, key: ApiKey, metadata = {}) => ({
    action,
    actorId: getAuth(req).user.id,
    merchantId: key.merchantId,
    targetType: 'api_key',
    targetId: key.id,
    metadata: { name: key.name, kind: key.kind, ...metadata },
  });

  router.get('/', async (req, res) => {
    const keys = await forScope(engine, scopeOf(req)).apiKey.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 200,
    });
    res.json({ data: keys.map((key) => present(key)) });
  });

  router.post('/', ownerOnly, async (req, res) => {
    const { name, kind, scopes } = createApiKeyInput.parse(req.body);
    const scope = scopeOf(req);
    const { text, data } = generate(kind);
    const key = await inTransaction(engine, scope, async (tx) => {
      // Makes simultaneous requests take turns, so the limit is exact.
      await tx.$queryRaw`
        SELECT 1 FROM merchants WHERE id = ${scope.merchantId} FOR NO KEY UPDATE`;
      const now = new Date();
      const working = await tx.apiKey.count({
        where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      });
      if (working >= MAX_WORKING_KEYS) {
        throw new ApiError('LIMIT_REACHED', 'You have 20 working keys. Revoke one first.');
      }
      return tx.apiKey.create({
        data: {
          ...data,
          ...scope,
          name,
          scopes: [...new Set(scopes)],
          createdById: getAuth(req).user.id,
        },
      });
    });
    await writeAudit(deps.db, req, audit(req, 'api_key.created', key, { scopes: key.scopes }));
    const body: NewApiKey = { ...present(key), key: text };
    res.status(201).json({ data: body });
  });

  /** Locks a key that still works, so it cannot be replaced twice at once. */
  async function lockWorkingKey(
    tx: Parameters<Parameters<typeof inTransaction>[2]>[0],
    id: string,
    scope: TenantScope,
  ) {
    await tx.$queryRaw`
      SELECT 1 FROM api_keys WHERE id = ${id} AND "merchantId" = ${scope.merchantId} FOR UPDATE`;
    const key = await tx.apiKey.findUnique({ where: { id } });
    if (!key) throw new ApiError('NOT_FOUND', 'API key not found.');
    if (key.protected) {
      throw new ApiError('FORBIDDEN', 'The demo store needs this key, so it stays as it is.');
    }
    if (present(key).status !== 'ACTIVE') {
      throw new ApiError('VALIDATION_FAILED', 'This key has already stopped working.');
    }
    return key;
  }

  /** Makes a new key with the same permissions and lets the old one run out. */
  router.post('/:keyId/rotate', ownerOnly, async (req, res) => {
    const { overlapHours } = rotateApiKeyInput.parse(req.body);
    const scope = scopeOf(req);
    const { old, key, text } = await inTransaction(engine, scope, async (tx) => {
      const old = await lockWorkingKey(tx, String(req.params.keyId), scope);
      if (old.expiresAt) {
        throw new ApiError('VALIDATION_FAILED', 'This key has already been replaced.');
      }
      const { text, data } = generate(old.kind);
      const now = new Date();
      await tx.apiKey.update({
        where: { id: old.id },
        data: overlapHours
          ? { expiresAt: new Date(now.getTime() + overlapHours * HOUR) }
          : { revokedAt: now },
      });
      const key = await tx.apiKey.create({
        data: {
          ...data,
          ...scope,
          name: old.name,
          scopes: old.scopes,
          createdById: getAuth(req).user.id,
        },
      });
      return { old, key, text };
    });
    await writeAudit(
      deps.db,
      req,
      audit(req, 'api_key.rotated', old, { replacedBy: key.id, overlapHours }),
    );
    const body: NewApiKey = { ...present(key), key: text };
    res.status(201).json({ data: body });
  });

  router.post('/:keyId/revoke', ownerOnly, async (req, res) => {
    const scope = scopeOf(req);
    const key = await inTransaction(engine, scope, async (tx) => {
      const { id } = await lockWorkingKey(tx, String(req.params.keyId), scope);
      return tx.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
    });
    await writeAudit(deps.db, req, audit(req, 'api_key.revoked', key));
    res.json({ data: present(key) });
  });

  return router;
}
