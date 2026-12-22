import type { Database } from '@forgepay/db';
import type { Engine } from '@forgepay/engine';
import type { Monitor, Producer } from '@forgepay/queue';
import type { Webhooks } from '@forgepay/webhooks';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import type { Config } from './config.ts';

/** Everything the app needs from outside. Tests pass in their own versions. */
export type Deps = {
  config: Config;
  db: Database;
  redis: Redis;
  engine: Engine;
  /** Hands work to the background worker. */
  producer: Pick<Producer, 'sendEmail' | 'scheduleExpiry'>;
  webhooks: Webhooks;
  monitor: Pick<Monitor, 'read' | 'requestReconciliation'>;
  logger: Logger;
};
