import { createDatabase } from '@forgepay/db';
import type { Engine } from '@forgepay/engine';
import { createProviders } from '@forgepay/providers';
import { createMailSender, startWorkers } from '@forgepay/jobs';
import {
  connectProducer,
  connectWorker,
  createMonitor,
  createProducer,
  createSecretBox,
} from '@forgepay/queue';
import { createSender, createWebhooks } from '@forgepay/webhooks';
import { createApp } from './app.ts';
import { loadConfig, loadLocalEnvFile } from './config.ts';
import { createLogger } from './lib/logger.ts';

loadLocalEnvFile();
const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const db = createDatabase(config.DATABASE_URL);
const redis = connectProducer(config.REDIS_URL);
redis.on('error', (err) => logger.error({ err }, 'Redis connection problem'));
const producer = createProducer(redis, config.APP_SECRET);
const engine: Engine = {
  db,
  providers: createProviders(db),
  clock: () => new Date(),
  // If Redis is down, the worker's regular sweep finds the events instead.
  onEvents: () =>
    void producer
      .announceEvents()
      .catch((err: unknown) => logger.error({ err }, 'New events not announced')),
};
const allowPrivate = config.WEBHOOKS_ALLOW_PRIVATE;
const webhooks = createWebhooks({
  engine,
  box: createSecretBox(config.APP_SECRET),
  allowPrivate,
  send: createSender({ allowPrivate }),
  // Saved already, so a failure here only means a short wait for the sweep.
  schedule: (id, at) =>
    producer
      .scheduleDelivery(id, at)
      .catch((err: unknown) => logger.error({ err, id }, 'Delivery not scheduled')),
});

const monitor = createMonitor(redis);

const app = createApp({ config, db, redis, engine, producer, webhooks, monitor, logger });
const server = app.listen(config.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'The API could not start');
    process.exit(1);
  }
  logger.info(`ForgePay API listening on port ${config.PORT}`);
});

async function startBackgroundJobs() {
  const connection = connectWorker(config.REDIS_URL);
  connection.on('error', (err) => logger.error({ err }, 'Redis connection problem'));
  const workers = await startWorkers({
    engine,
    connection,
    appSecret: config.APP_SECRET,
    sendMail: config.SMTP_URL
      ? createMailSender(config.SMTP_URL, config.EMAIL_FROM)
      : () => Promise.reject(new Error('SMTP_URL is not set')),
    allowPrivateWebhooks: allowPrivate,
    logger,
  });
  logger.info('Background jobs are running inside the API');
  return async () => {
    await workers.close();
    await connection.quit();
  };
}
const stopBackgroundJobs = config.RUN_WORKER ? await startBackgroundJobs() : null;

/** Lets requests in progress finish before exiting. */
function shutDown(signal: string) {
  logger.info(`${signal} received, shutting down`);
  setTimeout(() => process.exit(1), 20_000).unref();
  server.close(async () => {
    await stopBackgroundJobs?.();
    await Promise.all([producer.close(), monitor.close()]);
    await Promise.allSettled([db.$disconnect(), redis.quit()]);
    process.exit(0);
  });
}
process.on('SIGTERM', () => shutDown('SIGTERM'));
process.on('SIGINT', () => shutDown('SIGINT'));
