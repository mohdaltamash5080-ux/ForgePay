import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import { createSecretBox } from './secret-box.ts';

export { createSecretBox } from './secret-box.ts';

export const QUEUES = {
  email: 'email',
  payments: 'payments',
  maintenance: 'maintenance',
} as const;

export type Email = { to: string; subject: string; text: string };
export type SealedEmailJob = { sealed: string };
export type ExpiryJob = { paymentId: string; merchantId: string; mode: 'TEST' | 'LIVE' };

/** Workers wait as long as it takes for Redis to come back. */
export const connectWorker = (url: string) => new Redis(url, { maxRetriesPerRequest: null });

/** Web requests give up quickly instead of hanging. */
export const connectProducer = (url: string) => new Redis(url, { maxRetriesPerRequest: 1 });

/** The API's side of the queues: it adds jobs, and the worker does them. */
export function createProducer(connection: Redis, appSecret: string) {
  const box = createSecretBox(appSecret);
  const emails = new Queue<SealedEmailJob>(QUEUES.email, { connection });
  const payments = new Queue<ExpiryJob>(QUEUES.payments, { connection });

  return {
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
      await Promise.all([emails.close(), payments.close()]);
    },
  };
}

export type Producer = ReturnType<typeof createProducer>;
