import { defineConfig, devices } from '@playwright/test';

// Needs PostgreSQL, Redis and Mailpit running, and the database migrated.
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
  ],
});
