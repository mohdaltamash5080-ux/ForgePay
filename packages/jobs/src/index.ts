import { cleanUp, reconcileAll, resolvePayment, sweep, type Engine } from '@forgepay/engine';
import {
  createSecretBox,
  QUEUES,
  type Email,
  type ExpiryJob,
  type SealedEmailJob,
} from '@forgepay/queue';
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
  logger: Logger;
};

/** Starts one worker per queue, plus the timetable for regular jobs. */
export async function startWorkers(deps: WorkerDeps) {
  const { engine, connection, appSecret, sendMail, logger } = deps;
  const box = createSecretBox(appSecret);

  async function maintain(job: Job) {
    switch (job.name) {
      case 'sweep': {
        const { failures, ...counts } = await sweep(engine);
        for (const { id, error } of failures) {
          logger.error({ err: error, id }, 'Could not finish a pending record');
        }
        if (Object.values(counts).some(Boolean)) logger.info(counts, 'Sweep finished records');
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
  await Promise.all([
    timetable.upsertJobScheduler('sweep', { every: 15_000 }, { name: 'sweep', ...template }),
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

  return {
    /** Finishes the jobs in progress, then stops. */
    async close() {
      await Promise.all([...workers.map((worker) => worker.close()), timetable.close()]);
    },
  };
}
