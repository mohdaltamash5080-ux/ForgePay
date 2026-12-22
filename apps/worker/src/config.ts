import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),
  SMTP_URL: z.url(),
  EMAIL_FROM: z.string().default('ForgePay <no-reply@forgepay.test>'),
  APP_SECRET: z.string().min(32),
  /** Lets webhooks reach this computer. Refused in production. */
  WEBHOOKS_ALLOW_PRIVATE: z
    .stringbool()
    .default(false)
    .refine((allowed) => !allowed || process.env.NODE_ENV !== 'production', 'Not in production'),
  LOG_LEVEL: z.string().default('info'),
});

/** Reads settings, using the repository's .env file outside production. */
export function loadConfig() {
  const file = resolve(import.meta.dirname, '../../../.env');
  if (process.env.NODE_ENV !== 'production' && existsSync(file)) process.loadEnvFile(file);
  const result = schema.safeParse(process.env);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid settings:\n${problems.join('\n')}\nRun "pnpm env:create" first.`);
}
