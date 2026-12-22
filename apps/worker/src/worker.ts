import { createDatabase } from '@forgepay/db';
import { createMailSender, startWorkers } from '@forgepay/jobs';
import { createProviders } from '@forgepay/providers';
import { connectWorker } from '@forgepay/queue';
import { pino } from 'pino';
import { loadConfig } from './config.ts';

const config = loadConfig();
const logger = pino({ level: config.LOG_LEVEL });
const db = createDatabase(config.DATABASE_URL);
const connection = connectWorker(config.REDIS_URL);
connection.on('error', (err) => logger.error({ err }, 'Redis connection problem'));

const workers = await startWorkers({
  engine: { db, providers: createProviders(db), clock: () => new Date() },
  connection,
  appSecret: config.APP_SECRET,
  sendMail: createMailSender(config.SMTP_URL, config.EMAIL_FROM),
  allowPrivateWebhooks: config.WEBHOOKS_ALLOW_PRIVATE,
  logger,
});
logger.info('ForgePay worker started');

async function shutDown(signal: string) {
  logger.info(`${signal} received, finishing current jobs`);
  setTimeout(() => process.exit(1), 20_000).unref();
  await workers.close();
  await Promise.allSettled([db.$disconnect(), connection.quit()]);
  process.exit(0);
}
process.on('SIGTERM', () => void shutDown('SIGTERM'));
process.on('SIGINT', () => void shutDown('SIGINT'));
