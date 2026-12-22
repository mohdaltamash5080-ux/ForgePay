import { newId, type IdKind, type Prisma } from '@forgepay/db';
import { EngineError, type TenantScope } from '@forgepay/engine';
import type { Request, Response } from 'express';
import type { Deps } from '../deps.ts';
import { hashToken } from './crypto.ts';
import { ApiError } from './errors.ts';

const LIFETIME_MS = 24 * 3_600_000;
const LOCK_MS = 60_000;

/** The same JSON always gives the same text, whatever order its keys are in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

type Options<T extends object> = {
  kind: IdKind;
  /** Must be safe to repeat with the same ID. */
  create: (id: string) => Promise<T>;
  /** Adds anything secret just before sending, so that it is never stored. */
  decorate?: (body: T) => object | Promise<object>;
};

/**
 * Makes a POST safe to retry. The merchant sends an Idempotency-Key; sending it
 * again returns the first answer instead of doing the work twice.
 *
 * The new record's ID is chosen and saved before any work starts. If the server
 * stops half-way, the retry continues with that same ID rather than a new one.
 */
export async function respondOnce<T extends object>(
  { db }: Deps,
  scope: TenantScope,
  req: Request,
  res: Response,
  { kind, create, decorate = (body) => body }: Options<T>,
): Promise<void> {
  const key = req.get('idempotency-key') ?? '';
  if (!/^[\x21-\x7e]{1,255}$/.test(key)) {
    throw new ApiError(
      'IDEMPOTENCY_KEY_REQUIRED',
      'Send an Idempotency-Key header: any text that is unique to this request, up to 255 characters.',
    );
  }
  const endpoint = `${req.method} ${req.baseUrl}${req.path}`;
  const requestHash = hashToken(canonical(req.body));
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + LOCK_MS);
  const unique = { ...scope, endpoint, key };

  await db.idempotencyRecord.deleteMany({ where: { ...unique, expiresAt: { lte: now } } });
  const { count: created } = await db.idempotencyRecord.createMany({
    data: {
      id: newId('idempotencyRecord'),
      ...unique,
      requestHash,
      resourceId: newId(kind),
      lockedUntil,
      expiresAt: new Date(now.getTime() + LIFETIME_MS),
    },
    skipDuplicates: true,
  });

  const record = await db.idempotencyRecord.findFirst({ where: unique });
  // Missing only if the first request was refused and removed a moment ago.
  if (!record) throw inProgress();
  if (record.requestHash !== requestHash) {
    throw new ApiError(
      'IDEMPOTENCY_KEY_REUSED',
      'This Idempotency-Key was already used for a different request.',
    );
  }
  if (record.status === 'COMPLETED') {
    res.set('Idempotent-Replayed', 'true');
    res.status(record.responseStatus!).json({ data: await decorate(record.responseBody as T) });
    return;
  }
  if (created === 0) {
    // Take over only if the first request's lock has run out.
    const { count } = await db.idempotencyRecord.updateMany({
      where: { id: record.id, status: 'IN_PROGRESS', lockedUntil: { lte: now } },
      data: { lockedUntil },
    });
    if (count === 0) throw inProgress();
  }

  let body: T;
  try {
    body = await create(record.resourceId);
  } catch (error) {
    // Refused before anything was created: the key may be used again.
    // Unexpected failure: keep the ID and let a retry continue straight away.
    const where = { id: record.id, status: 'IN_PROGRESS' as const };
    if (error instanceof EngineError) await db.idempotencyRecord.deleteMany({ where });
    else await db.idempotencyRecord.updateMany({ where, data: { lockedUntil: new Date() } });
    throw error;
  }
  await db.idempotencyRecord.update({
    where: { id: record.id },
    data: {
      status: 'COMPLETED',
      responseStatus: 201,
      responseBody: body as Prisma.InputJsonObject,
    },
  });
  res.status(201).json({ data: await decorate(body) });
}

const inProgress = () =>
  new ApiError('REQUEST_IN_PROGRESS', 'The first request with this key is still running.', {
    retryAfter: 1,
  });
