import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().default(4000),
    DATABASE_URL: z.url(),
    REDIS_URL: z.url(),
    /** Leave out to close sign-up and password reset, which cannot work without email. */
    SMTP_URL: z.url().optional(),
    EMAIL_FROM: z.string().default('ForgePay <no-reply@forgepay.test>'),
    /** Runs the background jobs inside the API, for hosts without a separate worker. */
    RUN_WORKER: z.stringbool().default(false),
    /** The one browser origin allowed to use the dashboard API. */
    WEB_ORIGIN: z.url().transform((url) => new URL(url).origin),
    /** Signs CSRF and checkout tokens, and encrypts queued email. */
    APP_SECRET: z.string().min(32, 'APP_SECRET must have at least 32 characters'),
    /**
     * Proves that a request came through our website. The website puts it in the
     * address, so set the same value there. Without it, both ways in look alike.
     */
    PROXY_SECRET: z
      .string()
      .regex(/^[\w-]{32,200}$/, 'Use at least 32 letters, digits, - or _')
      .optional(),
    /** How many trusted proxies a visitor of the website passes (to find their IP). */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
    /** Lets webhooks reach this computer. Refused in production. */
    WEBHOOKS_ALLOW_PRIVATE: z.stringbool().default(false),
    /** Shows a button that logs visitors in to the shared demo account, without a password. */
    DEMO_LOGIN: z.stringbool().default(false),
    /** The demo store's address, for a link on the home page. */
    STORE_URL: z.url().optional(),
    LOG_LEVEL: z.string().default('info'),
  })
  .refine((config) => config.NODE_ENV !== 'production' || !config.WEBHOOKS_ALLOW_PRIVATE, {
    message: 'Must be false in production, or merchants could reach the private network',
    path: ['WEBHOOKS_ALLOW_PRIVATE'],
  });

export type Config = z.infer<typeof schema>;

/** Reads settings once at start-up and stops with a clear message if any are wrong. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  throw new Error(
    `Invalid settings:\n${problems.join('\n')}\nRun "pnpm env:create" to create a .env file.`,
  );
}

/** Local development keeps settings in the repository root's .env file. */
export function loadLocalEnvFile() {
  const file = resolve(import.meta.dirname, '../../../.env');
  if (process.env.NODE_ENV !== 'production' && existsSync(file)) process.loadEnvFile(file);
}
