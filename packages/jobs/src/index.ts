import {
  cleanUp,
  reconcileAll,
  resolvePayment,
  scanForRisk,
  sweep,
  type Engine,
} from '@forgepay/engine';
import {
  createSecretBox,
  createWebhookQueue,
  QUEUES,
  reportWorkerAlive,
  type Email,
  type ExpiryJob,
  type SealedEmailJob,
  type WebhookJob,
} from '@forgepay/queue';
import { createSender, createWebhooks } from '@forgepay/webhooks';
import { Queue, Worker, type Job } from 'bullmq';
import type { Redis } from 'ioredis';
import { createTransport } from 'nodemailer';
import type { Logger } from 'pino';

/** Sends through any SMTP service. */
export function createMailSender(smtpUrl: string, from: string) {
  const transport = createTransport(smtpUrl);
  return (email: Email) => transport.sendMail({ from, ...email });
}

export type WorkerDeps = {
  engine: Engine;
  connection: Redis;
  appSecret: string;
  sendMail: (email: Email) => Promise<unknown>;
  /** Lets webhooks reach this computer. For local development only. */
  allowPrivateWebhooks: boolean;
  logger: Logger;
  /** How often to make sure that the timetable is still there. */
  timetableCheckMs?: number;
};

/** Sweep, risk, clean-up and reconciliation. */
const REGULAR_JOBS = 4;

/** Starts one worker per queue, plus the timetable for regular jobs. */
export async function startWorkers(deps: WorkerDeps) {
  const { connection, appSecret, sendMail, allowPrivateWebhooks, logger } = deps;
  const { timetableCheckMs = 30_000 } = deps;
  const box = createSecretBox(appSecret);
  const webhookQueue = createWebhookQueue(connection);
  const engine: Engine = {
    ...deps.engine,
    onEvents: () =>
      void webhookQueue
        .announceEvents()
        .catch((err: unknown) => logger.error({ err }, 'New events not announced')),
  };
  const webhooks = createWebhooks({
    engine,
    box,
    allowPrivate: allowPrivateWebhooks,
    send: createSender({ allowPrivate: allowPrivateWebhooks }),
    schedule: webhookQueue.scheduleDelivery,
  });

  async function maintain(job: Job) {
    switch (job.name) {
      case 'sweep': {
        const { failures, ...counts } = await sweep(engine);
        for (const { id, error } of failures) {
          logger.error({ err: error, id }, 'Could not finish a pending record');
        }
        const deliveries = await webhooks.sweep();
        if (deliveries || Object.values(counts).some(Boolean)) {
          logger.info({ ...counts, deliveries }, 'Sweep finished records');
        }
        await reportWorkerAlive(connection, new Date());
        return;
      }
      case 'risk': {
        // Looks back further than the timetable needs, in case it was stopped.
        const flags = await scanForRisk(engine, new Date(Date.now() - 6 * 3_600_000));
        if (flags) logger.warn({ flags }, 'New risk flags');
        return;
      }
      case 'clean-up':
        logger.info(await cleanUp(engine), 'Old records deleted');
        return;
      case 'reconcile':
        for (const result of await reconcileAll(engine)) {
          const level = result.status === 'CLEAN' ? 'info' : 'error';
          logger[level](result, 'Reconciliation finished');
        }
        return;
      default:
        throw new Error(`Unknown maintenance job: ${job.name}`);
    }
  }

  const workers = [
    new Worker<SealedEmailJob>(
      QUEUES.email,
      async (job) => void (await sendMail(JSON.parse(box.open(job.data.sealed)) as Email)),
      { connection, concurrency: 5 },
    ),
    new Worker<ExpiryJob>(
      QUEUES.payments,
      async ({ data: { paymentId, merchantId, mode } }) =>
        void (await resolvePayment(engine, { merchantId, mode }, paymentId)),
      { connection, concurrency: 10 },
    ),
    new Worker<WebhookJob>(
      QUEUES.webhooks,
      async ({ data: { deliveryId } }) =>
        void (await (deliveryId ? webhooks.deliver(deliveryId) : webhooks.dispatch())),
      { connection, concurrency: 20 },
    ),
    new Worker(QUEUES.maintenance, maintain, { connection }),
  ];
  for (const worker of workers) {
    worker.on('error', (err) => logger.error({ err }, 'Worker problem'));
    worker.on('failed', (job, err) => {
      logger.error({ err, queue: worker.name, jobId: job?.id }, 'Job failed');
    });
  }

  // Redis holds one copy of this timetable, however many workers are running.
  const timetable = new Queue(QUEUES.maintenance, { connection });
  const template = { opts: { removeOnComplete: true, removeOnFail: { count: 100 } } };
  const setTimetable = () =>
    Promise.all([
      timetable.upsertJobScheduler('sweep', { every: 15_000 }, { name: 'sweep', ...template }),
      timetable.upsertJobScheduler('risk', { every: 60_000 }, { name: 'risk', ...template }),
      timetable.upsertJobScheduler(
        'clean-up',
        { pattern: '15 * * * *' },
        { name: 'clean-up', ...template },
      ),
      timetable.upsertJobScheduler(
        'reconcile',
        { pattern: '30 2 * * *' },
        { name: 'reconcile', ...template },
      ),
    ]);
  await setTimetable();

  // Redis can lose everything in a restart, and with it the timetable. Then no
  // payment would expire and no webhook would be tried again, so keep checking.
  const guard = setInterval(() => {
    void timetable
      .getJobSchedulersCount()
      .then(async (count) => {
        if (count >= REGULAR_JOBS) return;
        logger.warn({ count }, 'The timetable was lost, setting it again');
        await setTimetable();
      })
      .catch((err: unknown) => logger.error({ err }, 'The timetable could not be checked'));
  }, timetableCheckMs);

  return {
    /** Finishes the jobs in progress, then stops. */
    async close() {
      clearInterval(guard);
      await Promise.all(workers.map((worker) => worker.close()));
      await Promise.all([timetable.close(), webhookQueue.close()]);
    },
  };
}
