import type {
  CreateWebhookInput,
  DeliveriesQuery,
  DeliveryDetail,
  DeliveryRow,
  ListQuery,
  UpdateWebhookInput,
  WebhookBody,
} from '@forgepay/contracts';
import {
  newId,
  newWebhookSecret,
  type Prisma,
  type WebhookDelivery,
  type WebhookEndpoint,
  type WebhookEvent,
} from '@forgepay/db';
import {
  cursorFilter,
  EngineError,
  inTransaction,
  notFound,
  toPage,
  type Engine,
  type TenantScope,
} from '@forgepay/engine';
import { checkWebhookUrl } from './address.ts';
import type { Send } from './send.ts';
import { PRACTICE_HOST } from './send.ts';
import { signWebhook } from './signature.ts';

export const MAX_ATTEMPTS = 8;
export const MAX_ENDPOINTS = 10;
/** A worker that has been "sending" for longer than this must have stopped. */
const CLAIM_MS = 60_000;
const BATCH = 100;
/** Longer than a weekend, so that a server that broke on Friday can be fixed on Monday. */
export const FAILING_LIMIT_MS = 5 * 86_400_000;

/** 10 s, 40 s, 2.7 min, 11 min, 43 min, 2.8 h, 11 h: about 15 hours in total. */
export function retryDelayMs(attemptNumber: number, random = Math.random()): number {
  const base = 10_000 * 4 ** (attemptNumber - 1);
  // Up to 10% extra, so that many failures do not all return at one moment.
  return Math.round(base * (1 + random * 0.1));
}

type Options = {
  engine: Engine;
  /** Encrypts signing secrets in the database. */
  box: { seal(text: string): string; open(sealed: string): string };
  send: Send;
  allowPrivate: boolean;
  /** Hands an attempt to a background worker. The database stays the record. */
  schedule: (deliveryId: string, at: Date) => Promise<unknown>;
};

const presentEndpoint = (endpoint: WebhookEndpoint): WebhookBody => ({
  id: endpoint.id,
  object: 'webhook',
  mode: endpoint.mode,
  url: endpoint.url,
  events: endpoint.events,
  enabled: endpoint.disabledAt === null,
  disabledReason: !endpoint.disabledAt ? null : endpoint.disabledByFailures ? 'FAILING' : 'MANUAL',
  createdAt: endpoint.createdAt.toISOString(),
});

const presentDelivery = (row: WebhookDelivery & { event: { type: string } }): DeliveryRow => ({
  id: row.id,
  eventId: row.eventId,
  eventType: row.event.type,
  attemptNumber: row.attemptNumber,
  status: row.status,
  responseStatus: row.responseStatus,
  errorMessage: row.errorMessage,
  durationMs: row.durationMs,
  scheduledFor: row.scheduledFor.toISOString(),
  finishedAt: row.finishedAt?.toISOString() ?? null,
});

/** The exact text that is signed and sent. It is the same on every attempt. */
const bodyOf = ({ id, type, mode, createdAt, payload }: WebhookEvent) =>
  JSON.stringify({
    id,
    object: 'event',
    type,
    mode,
    createdAt: createdAt.toISOString(),
    data: payload,
  });

export function createWebhooks({ engine, box, send, allowPrivate, schedule }: Options) {
  const { db, clock } = engine;

  // ------------------------------------------------------------- Endpoints

  async function findEndpoint(scope: TenantScope, id: string) {
    const endpoint = await inTransaction(engine, scope, (tx) =>
      tx.webhookEndpoint.findUnique({ where: { id } }),
    );
    if (!endpoint) throw notFound('Webhook');
    return endpoint;
  }

  /** Creates an endpoint. Calling again with the same ID returns the first one. */
  async function create(scope: TenantScope, id: string, input: CreateWebhookInput) {
    const url = checkWebhookUrl(input.url, allowPrivate);
    return inTransaction(engine, scope, async (tx) => {
      await lockMerchant(tx, scope);
      const existing = await tx.webhookEndpoint.findUnique({ where: { id } });
      if (existing) return presentEndpoint(existing);
      await assertAllowedHere(tx, scope, url);
      await assertRoom(tx);
      const endpoint = await tx.webhookEndpoint.create({
        data: {
          id,
          ...scope,
          url,
          events: [...new Set(input.events)],
          encryptedSecret: box.seal(newWebhookSecret()),
          createdAt: clock(),
        },
      });
      return presentEndpoint(endpoint);
    });
  }

  /**
   * Anyone may open the shared demo business. Its webhooks go only to the
   * practice address, so that nobody can aim ForgePay at a stranger's server.
   */
  async function assertAllowedHere(tx: Tx, scope: TenantScope, url: string | undefined) {
    if (url === undefined || new URL(url).hostname === PRACTICE_HOST) return;
    const [merchant] = await tx.$queryRaw<{ shared: boolean }[]>`
      SELECT shared FROM merchants WHERE id = ${scope.merchantId}`;
    if (merchant?.shared) {
      throw new EngineError(
        'WEBHOOK_URL_NOT_ALLOWED',
        `In the shared demo, webhooks can only go to https://${PRACTICE_HOST}/ok, /fail, /recover or /timeout.`,
      );
    }
  }
  const assertChangeable = (endpoint: WebhookEndpoint) => {
    if (endpoint.protected) {
      throw new EngineError(
        'FORBIDDEN',
        'The demo store needs this webhook, so it stays as it is.',
      );
    }
  };

  type Tx = Parameters<Parameters<typeof inTransaction>[2]>[0];
  /** Two requests at once must not both see room for one more endpoint. */
  const lockMerchant = (tx: Tx, scope: TenantScope) =>
    tx.$queryRaw`SELECT 1 FROM merchants WHERE id = ${scope.merchantId} FOR NO KEY UPDATE`;
  async function assertRoom(tx: Tx) {
    if ((await tx.webhookEndpoint.count({ where: { disabledAt: null } })) >= MAX_ENDPOINTS) {
      throw new EngineError(
        'LIMIT_REACHED',
        `You can have ${MAX_ENDPOINTS} active webhooks. Switch one off first.`,
      );
    }
  }

  async function update(scope: TenantScope, id: string, input: UpdateWebhookInput) {
    const url = input.url === undefined ? undefined : checkWebhookUrl(input.url, allowPrivate);
    return inTransaction(engine, scope, async (tx) => {
      await lockMerchant(tx, scope);
      const endpoint = await tx.webhookEndpoint.findUnique({ where: { id } });
      if (!endpoint) throw notFound('Webhook');
      assertChangeable(endpoint);
      await assertAllowedHere(tx, scope, url);
      const switchOn = input.enabled === true && endpoint.disabledAt !== null;
      if (switchOn) await assertRoom(tx);
      const updated = await tx.webhookEndpoint.update({
        where: { id },
        data: {
          ...(url !== undefined && { url }),
          ...(input.events && { events: [...new Set(input.events)] }),
          ...(switchOn && { disabledAt: null, disabledByFailures: false, failingSince: null }),
          ...(input.enabled === false && { disabledAt: endpoint.disabledAt ?? clock() }),
        },
      });
      return presentEndpoint(updated);
    });
  }

  const get = async (scope: TenantScope, id: string) =>
    presentEndpoint(await findEndpoint(scope, id));

  const revealSecret = async (scope: TenantScope, id: string) =>
    box.open((await findEndpoint(scope, id)).encryptedSecret);

  /**
   * The old secret stops at once. Nothing is lost while the merchant updates
   * their server, because refused webhooks are sent again.
   */
  async function rotateSecret(scope: TenantScope, id: string): Promise<string> {
    assertChangeable(await findEndpoint(scope, id));
    const secret = newWebhookSecret();
    await inTransaction(engine, scope, (tx) =>
      tx.webhookEndpoint.update({ where: { id }, data: { encryptedSecret: box.seal(secret) } }),
    );
    return secret;
  }

  async function list(scope: TenantScope, { limit, cursor }: ListQuery) {
    const rows = await inTransaction(engine, scope, (tx) =>
      tx.webhookEndpoint.findMany({
        where: cursorFilter(cursor),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
    );
    const { items, nextCursor } = toPage(rows, limit);
    return { items: items.map(presentEndpoint), nextCursor };
  }

  // -------------------------------------------------------------- Delivery

  /**
   * Turns saved events into deliveries, one per interested endpoint. Several
   * workers may run this at once: each locks the events it takes, and the
   * others skip those.
   */
  async function dispatch(): Promise<number> {
    let total = 0;
    for (;;) {
      const now = clock();
      const { taken, deliveries } = await db.$transaction(async (tx) => {
        const ids = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM webhook_events WHERE "dispatchedAt" IS NULL
          ORDER BY "createdAt", id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED`;
        const where = { id: { in: ids.map(({ id }) => id) } };
        const events = await tx.webhookEvent.findMany({ where, omit: { payload: true } });
        const endpoints = await tx.webhookEndpoint.findMany({
          where: { disabledAt: null, merchantId: { in: events.map((e) => e.merchantId) } },
        });
        const deliveries = events.flatMap((event) =>
          endpoints
            .filter(
              (endpoint) =>
                endpoint.merchantId === event.merchantId &&
                endpoint.mode === event.mode &&
                endpoint.events.includes(event.type) &&
                // Nobody wants a flood of old events on the day they sign up.
                endpoint.createdAt <= event.createdAt,
            )
            .map((endpoint) => ({
              id: newId('webhookDelivery'),
              merchantId: event.merchantId,
              mode: event.mode,
              eventId: event.id,
              endpointId: endpoint.id,
              attemptNumber: 1,
              scheduledFor: now,
              createdAt: now,
            })),
        );
        await tx.webhookDelivery.createMany({ data: deliveries });
        await tx.webhookEvent.updateMany({ where, data: { dispatchedAt: now } });
        return { taken: ids.length, deliveries };
      });
      for (const { id } of deliveries) await schedule(id, now);
      total += deliveries.length;
      if (taken < BATCH) return total;
    }
  }

  /**
   * Switches a webhook off when nothing has arrived for days. One success starts
   * afresh, and one bad moment after a quiet week is not enough: ForgePay must
   * also have given up on an event.
   */
  async function noteHealth(
    tx: Prisma.TransactionClient,
    id: string,
    result: 'SUCCEEDED' | 'FAILED' | 'DEAD',
    now: Date,
  ): Promise<void> {
    if (result === 'SUCCEEDED') {
      const where = { id, failingSince: { not: null } };
      await tx.webhookEndpoint.updateMany({ where, data: { failingSince: null } });
      return;
    }
    await tx.webhookEndpoint.updateMany({
      where: { id, failingSince: null },
      data: { failingSince: now },
    });
    if (result !== 'DEAD') return;
    const longAgo = new Date(now.getTime() - FAILING_LIMIT_MS);
    await tx.webhookEndpoint.updateMany({
      where: { id, disabledAt: null, failingSince: { lte: longAgo } },
      data: { disabledAt: now, disabledByFailures: true },
    });
  }

  /** Makes one attempt. Safe to call twice: only one caller gets to send it. */
  async function deliver(deliveryId: string): Promise<void> {
    const startedAt = clock();
    const claim = await db.webhookDelivery.updateMany({
      where: {
        id: deliveryId,
        status: 'PENDING',
        OR: [{ startedAt: null }, { startedAt: { lte: new Date(startedAt.getTime() - CLAIM_MS) } }],
      },
      data: { startedAt },
    });
    if (claim.count === 0) return;
    const { event, endpoint, attemptNumber } = await db.webhookDelivery.findUniqueOrThrow({
      where: { id: deliveryId },
      include: { event: true, endpoint: true },
    });
    const { id: eventId, merchantId, mode } = event;

    const isOff = endpoint.disabledAt !== null;
    const began = performance.now();
    const body = bodyOf(event);
    const outcome = isOff
      ? {
          ok: false,
          responseStatus: null,
          responseBody: null,
          errorMessage: 'Not sent: this webhook is switched off',
        }
      : await send({
          url: endpoint.url,
          body,
          attemptNumber,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'ForgePay-Webhooks/1',
            'ForgePay-Event-Id': eventId,
            'ForgePay-Signature': signWebhook(box.open(endpoint.encryptedSecret), body, startedAt),
          },
        });

    const finishedAt = clock();
    const retry = !outcome.ok && !isOff && attemptNumber < MAX_ATTEMPTS;
    const next = retry && {
      id: newId('webhookDelivery'),
      merchantId,
      mode,
      eventId,
      endpointId: endpoint.id,
      attemptNumber: attemptNumber + 1,
      scheduledFor: new Date(finishedAt.getTime() + retryDelayMs(attemptNumber)),
      createdAt: finishedAt,
    };
    const { ok, ...details } = outcome;
    const saved = await db.$transaction(async (tx) => {
      const { count } = await tx.webhookDelivery.updateMany({
        where: { id: deliveryId, status: 'PENDING', startedAt },
        data: {
          ...details,
          status: ok ? 'SUCCEEDED' : retry ? 'FAILED' : 'DEAD',
          durationMs: Math.round(performance.now() - began),
          finishedAt,
        },
      });
      if (count > 0 && next) await tx.webhookDelivery.createMany({ data: next });
      if (count > 0 && !isOff) {
        await noteHealth(tx, endpoint.id, ok ? 'SUCCEEDED' : retry ? 'FAILED' : 'DEAD', finishedAt);
      }
      return count > 0;
    });
    if (saved && next) await schedule(next.id, next.scheduledFor);
  }

  /** The safety net for lost jobs: finds everything that is overdue. */
  async function sweep(): Promise<number> {
    await dispatch();
    const now = clock().getTime();
    const overdue = await db.webhookDelivery.findMany({
      where: {
        status: 'PENDING',
        scheduledFor: { lte: new Date(now - 10_000) },
        OR: [{ startedAt: null }, { startedAt: { lte: new Date(now - CLAIM_MS) } }],
      },
      select: { id: true },
      orderBy: { scheduledFor: 'asc' },
      take: 500,
    });
    for (const { id } of overdue) await schedule(id, clock());
    return overdue.length;
  }

  // --------------------------------------------- History and manual sending

  async function listDeliveries(
    scope: TenantScope,
    endpointId: string,
    { status, limit, cursor }: DeliveriesQuery,
  ) {
    await findEndpoint(scope, endpointId);
    const rows = await inTransaction(engine, scope, (tx) =>
      tx.webhookDelivery.findMany({
        where: { endpointId, ...(status && { status }), ...cursorFilter(cursor) },
        include: { event: { select: { type: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
    );
    const { items, nextCursor } = toPage(rows, limit);
    return { items: items.map(presentDelivery), nextCursor };
  }

  async function getDelivery(scope: TenantScope, id: string): Promise<DeliveryDetail> {
    const row = await inTransaction(engine, scope, (tx) =>
      tx.webhookDelivery.findUnique({ where: { id }, include: { event: true } }),
    );
    if (!row) throw notFound('Delivery');
    return {
      ...presentDelivery(row),
      requestBody: bodyOf(row.event),
      responseBody: row.responseBody,
    };
  }

  /**
   * Sends an event again, now. If an attempt is already waiting for its turn,
   * that one is brought forward instead of adding another.
   */
  async function resend(scope: TenantScope, deliveryId: string): Promise<DeliveryRow> {
    const now = clock();
    const row = await inTransaction(engine, scope, async (tx) => {
      const original = await tx.webhookDelivery.findUnique({
        where: { id: deliveryId },
        include: { endpoint: true },
      });
      if (!original) throw notFound('Delivery');
      if (original.endpoint.disabledAt) {
        throw new EngineError('VALIDATION_FAILED', 'Switch this webhook on first.');
      }
      const { eventId, endpointId } = original;
      await tx.$queryRaw`
        SELECT 1 FROM webhook_events
        WHERE id = ${eventId} AND "merchantId" = ${scope.merchantId} FOR UPDATE`;
      const include = { event: { select: { type: true } } };
      const latest = await tx.webhookDelivery.findFirstOrThrow({
        where: { eventId, endpointId },
        orderBy: { attemptNumber: 'desc' },
        include,
      });
      if (latest.status === 'PENDING') {
        if (latest.startedAt) return latest;
        return tx.webhookDelivery.update({
          where: { id: latest.id },
          data: { scheduledFor: now },
          include,
        });
      }
      return tx.webhookDelivery.create({
        data: {
          id: newId('webhookDelivery'),
          ...scope,
          eventId,
          endpointId,
          attemptNumber: latest.attemptNumber + 1,
          scheduledFor: now,
          createdAt: now,
        },
        include,
      });
    });
    await schedule(row.id, now);
    return presentDelivery(row);
  }

  /** Sends a made-up event, so a merchant can try their server. */
  async function sendTest(scope: TenantScope, endpointId: string): Promise<DeliveryRow> {
    const endpoint = await findEndpoint(scope, endpointId);
    if (endpoint.disabledAt) {
      throw new EngineError('VALIDATION_FAILED', 'Switch this webhook on first.');
    }
    const now = clock();
    const row = await inTransaction(engine, scope, async (tx) => {
      const eventId = newId('webhookEvent');
      await tx.webhookEvent.create({
        data: {
          id: eventId,
          ...scope,
          type: 'webhook.test',
          payload: { message: 'Your webhook works.' },
          createdAt: now,
          dispatchedAt: now,
        },
      });
      return tx.webhookDelivery.create({
        data: {
          id: newId('webhookDelivery'),
          ...scope,
          eventId,
          endpointId,
          attemptNumber: 1,
          scheduledFor: now,
          createdAt: now,
        },
        include: { event: { select: { type: true } } },
      });
    });
    await schedule(row.id, now);
    return presentDelivery(row);
  }

  return {
    create,
    update,
    get,
    list,
    revealSecret,
    rotateSecret,
    dispatch,
    deliver,
    sweep,
    listDeliveries,
    getDelivery,
    resend,
    sendTest,
  };
}

export type Webhooks = ReturnType<typeof createWebhooks>;
