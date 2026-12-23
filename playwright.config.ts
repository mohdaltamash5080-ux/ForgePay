import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// The demo store test logs in with SEED_PASSWORD.
if (existsSync('.env')) process.loadEnvFile('.env');

// Needs PostgreSQL, Redis and Mailpit running, and the database migrated and seeded.
const JOURNEYS = /(payments|developers|store|slow-page)\.spec\.ts/;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  // On GitHub, failures also appear on the summary page of the run.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // The journeys that customers and merchants depend on, in the other engines.
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: JOURNEYS },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: JOURNEYS },
  ],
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
