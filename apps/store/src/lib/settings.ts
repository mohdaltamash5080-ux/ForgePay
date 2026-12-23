import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';
import { demoSecrets } from './demo-secrets.ts';

// The shop is a separate business that happens to share a repository. It takes
// only its own settings from the shared .env file, and none of ForgePay's.

const schema = z.object({
  FORGEPAY_URL: z.url(),
  FORGEPAY_SECRET_KEY: z.string().startsWith('fp_test_sk_'),
  FORGEPAY_WEBHOOK_SECRET: z.string().min(20),
  STORE_URL: z.url().transform((url) => new URL(url).origin),
  STORE_DATABASE_URL: z.url(),
});

export type Settings = z.infer<typeof schema>;

export function loadSettings(): Settings {
  const file = resolve(process.cwd(), '../../.env');
  const local = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  const shared = process.env.DEMO_STORE_SECRET;
  const made = shared ? demoSecrets(shared) : undefined;
  const result = schema.safeParse({
    FORGEPAY_URL: local.FORGEPAY_URL,
    FORGEPAY_SECRET_KEY: local.DEMO_SECRET_KEY ?? made?.apiKey,
    FORGEPAY_WEBHOOK_SECRET: local.DEMO_WEBHOOK_SECRET ?? made?.webhookSecret,
    STORE_URL: local.STORE_URL,
    STORE_DATABASE_URL: local.DATABASE_URL,
    ...Object.fromEntries(
      Object.keys(schema.shape).flatMap((name) =>
        process.env[name] ? [[name, process.env[name]]] : [],
      ),
    ),
  });
  if (result.success) return result.data;
  const names = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
  throw new Error(
    `The shop is missing settings: ${names}. Run "pnpm env:create" and "pnpm db:seed".`,
  );
}
