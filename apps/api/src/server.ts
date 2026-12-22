import { createDatabase } from '@forgepay/db';
import { createProviders } from '@forgepay/providers';
import { createMailSender, startWorkers } from '@forgepay/jobs';
import { connectProducer, connectWorker, createProducer } from '@forgepay/queue';
import { createApp } from './app.ts';
import { loadConfig, loadLocalEnvFile } from './config.ts';
import { createLogger } from './lib/logger.ts';

loadLocalEnvFile();
const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const db = createDatabase(config.DATABASE_URL);
const redis = connectProducer(config.REDIS_URL);
redis.on('error', (err) => logger.error({ err }, 'Redis connection problem'));
const engine = { db, providers: createProviders(db), clock: () => new Date() };
const producer = createProducer(redis, config.APP_SECRET);

const app = createApp({ config, db, redis, engine, producer, logger });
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
    await producer.close();
    await Promise.allSettled([db.$disconnect(), redis.quit()]);
    process.exit(0);
  });
}
process.on('SIGTERM', () => shutDown('SIGTERM'));
process.on('SIGINT', () => shutDown('SIGINT'));
