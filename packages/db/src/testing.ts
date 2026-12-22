import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const packageDir = resolve(import.meta.dirname, '..');

/**
 * Drops, recreates and migrates a throwaway database for automated tests, and
 * returns its URL. It only ever touches databases named "forgepay_test_*".
 */
export async function prepareTestDatabase(suffix: string): Promise<string> {
  if (!/^[a-z]+$/.test(suffix)) throw new Error('Use lower-case letters for the test suffix');

  const rootEnv = resolve(packageDir, '../../.env');
  if (!process.env.DATABASE_URL && existsSync(rootEnv)) process.loadEnvFile(rootEnv);
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. Run "pnpm env:create" first.');
  }

  const name = `forgepay_test_${suffix}`;
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }

  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${name}`;
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: url.href },
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });
  return url.href;
}
