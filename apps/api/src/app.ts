import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Deps } from './deps.ts';
import { errorHandler, notFoundHandler } from './lib/errors.ts';
import { identifyVisitor, plainTextOnly, refuseZeroBytes } from './middleware/entrance.ts';
import { requireTrustedOrigin } from './middleware/session.ts';
import { adminRoutes } from './modules/admin/routes.ts';
import { authRoutes } from './modules/auth/routes.ts';
import { checkoutRoutes } from './modules/checkout/routes.ts';
import { merchantRoutes } from './modules/merchants/routes.ts';
import { v1Routes } from './modules/v1/routes.ts';

export function createApp(deps: Deps) {
  const { config, db, redis, logger } = deps;
  const app = express();
  app.use(identifyVisitor(config));

  app.use(
    pinoHttp({
      logger,
      // Always our own ID, so callers cannot write arbitrary text into the logs.
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url?.startsWith('/health/') ?? false },
    }),
  );
  app.use(helmet());
  app.use(refuseZeroBytes);

  app.get('/health/live', (_req, res) => {
    res.json({ data: { status: 'ok' } });
  });
  app.get('/health/ready', async (req, res) => {
    const check = async (name: string, run: () => Promise<unknown>) => {
      try {
        await run();
        return true;
      } catch (err) {
        req.log.error({ err }, `${name} is not reachable`);
        return false;
      }
    };
    const [database, cache] = await Promise.all([
      check('PostgreSQL', () => db.$queryRaw`SELECT 1`),
      check('Redis', () => redis.ping()),
    ]);
    const ready = database && cache;
    res
      .status(ready ? 200 : 503)
      .json({ data: { status: ready ? 'ok' : 'unavailable', database, redis: cache } });
  });

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  const readJson = express.json({ limit: '32kb', reviver: plainTextOnly });

  // 1. The public API, for merchants' servers. No CORS headers on purpose:
  //    browsers must never hold a secret key.
  app.use('/api/v1', readJson, v1Routes(deps));

  // 2. The hosted checkout, for customers' browsers.
  app.use('/api/checkout', cors({ origin: config.WEB_ORIGIN }), readJson, checkoutRoutes(deps));

  // 3. The dashboard: cookie login, our web app only.
  const internal = express.Router();
  internal.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
  internal.use(requireTrustedOrigin(deps));
  internal.use(readJson, cookieParser());
  internal.use('/auth', authRoutes(deps));
  internal.use('/merchants', merchantRoutes(deps));
  internal.use('/admin', adminRoutes(deps));
  app.use('/api/internal', internal);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
