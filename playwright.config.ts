import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// The demo store test logs in with SEED_PASSWORD.
if (existsSync('.env')) process.loadEnvFile('.env');

// Needs PostgreSQL, Redis and Mailpit running, and the database migrated and seeded.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @forgepay/api start',
      url: 'http://localhost:4000/health/ready',
      reuseExistingServer: !process.env.CI,
    },
    {
      // Sends the emails that the test reads.
      command: 'pnpm --filter @forgepay/worker start',
      wait: { stdout: /ForgePay worker started/ },
    },
    {
      command: 'pnpm --filter @forgepay/web start',
      url: 'http://localhost:3000',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter @forgepay/store start',
      url: 'http://localhost:3001',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
