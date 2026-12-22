import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { QUEUES } from './names.ts';
import { createSecretBox } from './secret-box.ts';

export { createMonitor, reportWorkerAlive, type Monitor } from './monitor.ts';
export { QUEUES } from './names.ts';
export { createSecretBox } from './secret-box.ts';

export type Email = { to: string; subject: string; text: string };
export type SealedEmailJob = { sealed: string };
export type ExpiryJob = { paymentId: string; merchantId: string; mode: 'TEST' | 'LIVE' };

/** With an ID, sends that delivery. Without one, looks for new events to send. */
export type WebhookJob = { deliveryId?: string };

/** Workers wait as long as it takes for Redis to come back. */
export const connectWorker = (url: string) => new Redis(url, { maxRetriesPerRequest: null });

/** Web requests give up quickly instead of hanging. */
export const connectProducer = (url: string) => new Redis(url, { maxRetriesPerRequest: 1 });

/** Used by the API, and by the worker to schedule the next attempt. */
export function createWebhookQueue(connection: Redis) {
  const queue = new Queue<WebhookJob>(QUEUES.webhooks, { connection });
  const options = { removeOnComplete: true, removeOnFail: true };
  return {
    async scheduleDelivery(deliveryId: string, at: Date) {
      const delay = Math.max(at.getTime() - Date.now(), 0);
      await queue.add(
        'deliver',
        { deliveryId },
        // The ID stops copies piling up. "now" may overtake a job that is waiting.
        { ...options, delay, jobId: `${deliveryId}-${delay > 0 ? 'later' : 'now'}` },
      );
    },
    /** Says that new events are waiting in the database. */
    async announceEvents() {
      await queue.add('dispatch', {}, options);
    },
    close: () => queue.close(),
  };
}

/** The API's side of the queues: it adds jobs, and the worker does them. */
export function createProducer(connection: Redis, appSecret: string) {
  const box = createSecretBox(appSecret);
  const emails = new Queue<SealedEmailJob>(QUEUES.email, { connection });
  const payments = new Queue<ExpiryJob>(QUEUES.payments, { connection });

  const webhooks = createWebhookQueue(connection);

  return {
    ...webhooks,

    /** Emails can contain password reset links, so they are encrypted in Redis. */
    async sendEmail(email: Email) {
      await emails.add(
        'send',
        { sealed: box.seal(JSON.stringify(email)) },
        {
          attempts: 6,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: true,
          removeOnFail: { age: 86_400, count: 1_000 },
        },
      );
    },

    async scheduleExpiry(job: ExpiryJob, at: Date) {
      await payments.add('expire', job, {
        jobId: `expire-${job.paymentId}`,
        delay: Math.max(at.getTime() - Date.now(), 0),
        attempts: 3,
        backoff: { type: 'exponential', delay: 2_000 },
        removeOnComplete: true,
        removeOnFail: { age: 86_400, count: 1_000 },
      });
    },

    async close() {
      await Promise.all([emails.close(), payments.close(), webhooks.close()]);
    },
  };
}

export type Producer = ReturnType<typeof createProducer>;
