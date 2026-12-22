import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { signWebhook } from '../../packages/webhooks/src/signature.ts';
import { checkPage, signUp } from './helpers.ts';

const open = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click();

test('create, use, replace and revoke an API key', async ({ page, request }) => {
  await signUp(page, 'Omar Khan', 'Kettle House');
  await open(page, 'API keys');
  await page.getByRole('button', { name: 'New key' }).click();
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByText('Give the key a name')).toBeVisible();
  await page.getByLabel('Name').fill('Online shop');
  await checkPage(page);
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByText('Copy it now.')).toBeVisible();
  await checkPage(page);
  const key = (await page.getByRole('dialog').locator('code').textContent())!;

  const origin = new URL(page.url()).origin;
  const call = (secret: string) =>
    request.get(`${origin}/api/v1/payments`, { headers: { Authorization: `Bearer ${secret}` } });
  expect((await call(key)).status()).toBe(200);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect(page.getByText('Last used')).toBeVisible();
  expect(await page.content()).not.toContain(key);

  await page.getByRole('button', { name: 'Replace Online shop' }).click();
  await page.getByLabel('Not at all').check();
  await page.getByRole('button', { name: 'Replace key' }).click();
  await expect(page.getByText('Copy it now.')).toBeVisible();
  const next = (await page.getByRole('dialog').locator('code').textContent())!;
  expect((await call(key)).status()).toBe(401);
  expect((await call(next)).status()).toBe(200);
  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Revoke Online shop' }).click();
  await page.getByRole('button', { name: 'Revoke key' }).click();
  await expect(page.getByText('Online shop revoked')).toBeVisible();
  expect((await call(next)).status()).toBe(401);
});

test('a webhook is sent, fails, and can be sent again', async ({ page }) => {
  await signUp(page, 'Sara Dutta', 'Paper Shop');
  await open(page, 'Webhooks');
  await page.getByRole('button', { name: 'New webhook' }).click();
  await page.getByLabel('Send events to').fill('ftp://paper.example/hook');
  await page.getByRole('button', { name: 'Create webhook' }).click();
  await expect(page.getByText('The address must start with https')).toBeVisible();
  await page.getByLabel('Send events to').fill('https://sandbox.forgepay.test/fail');
  await checkPage(page);
  await page.getByRole('button', { name: 'Create webhook' }).click();
  await expect(page.getByRole('dialog').locator('code')).toContainText('whsec_');
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('link', { name: 'https://sandbox.forgepay.test/fail' }).click();
  await expect(page.getByText('Nothing sent yet')).toBeVisible();
  await page.getByRole('button', { name: 'Send test event' }).click();
  const row = page.getByRole('row', { name: 'webhook.test' });
  await expect(row.filter({ hasText: 'answered with status 500' })).toHaveCount(1, {
    timeout: 15_000,
  });
  await expect(row.filter({ hasText: 'Due' })).toHaveCount(1);
  await checkPage(page);

  // Repair the address, then send the failed one again.
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Send events to').fill('https://sandbox.forgepay.test/ok');
  await page.getByRole('button', { name: 'Save webhook' }).click();
  await expect(page.getByText('Webhook saved')).toBeVisible();
  await row.filter({ hasText: 'status 500' }).getByRole('button').click();
  await expect(page.getByText('Simulated failure')).toBeVisible();
  await checkPage(page);
  await page.getByRole('button', { name: 'Send again now' }).click();
  await expect(row.filter({ hasText: 'Succeeded' })).toHaveCount(1, { timeout: 15_000 });

  await page.getByRole('button', { name: 'Switch off' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Switch off' }).click();
  await expect(page.getByText('Webhook switched off')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send test event' })).toBeDisabled();
});

test('a payment link takes one payment and then closes', async ({ page, context }) => {
  await signUp(page, 'Vikram Rao', 'Rao Pottery');
  await open(page, 'Payment links');
  await page.getByRole('button', { name: 'New link' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByText('Enter an amount such as')).toBeVisible();
  await page.getByLabel('What is it for?').fill('Pottery class');
  await page.getByLabel('Amount in INR').fill('750');
  await page.getByLabel('Most payments').fill('1');
  await page.getByLabel('Last day').fill('2099-01-31');
  await checkPage(page);
  await page.getByRole('button', { name: 'Create link' }).click();
  const url = (await page.getByRole('dialog').locator('code').textContent())!;
  await page.getByRole('button', { name: 'Close' }).click();

  const customer = await context.newPage();
  await customer.goto(url);
  await customer.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(customer.getByText('Enter your name')).toBeVisible();
  await checkPage(customer);
  await customer.getByLabel('Your name').fill('Diya');
  await customer.getByLabel('Email').fill('diya@example.test');
  await customer.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(customer.getByText('Pottery class')).toBeVisible();
  await customer.getByRole('button', { name: 'Pay ₹750.00' }).click();
  await expect(customer.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
  await customer.goto(url);
  await expect(customer.getByText('This link is closed')).toBeVisible();
  await checkPage(customer);

  await expect(page.getByText('1 of 1 paid')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Limit reached')).toBeVisible();
  await customer.goto('/pay/does-not-exist');
  await expect(customer.getByText('This payment link does not exist')).toBeVisible();
});

test('the documentation is public, and its signature code really works', async ({ page }) => {
  await page.goto('/docs');
  const label = 'Check a signature in Node.js';
  const code = (await page.getByRole('region', { name: label }).textContent())!;
  const file = join(await mkdtemp(join(tmpdir(), 'forgepay-')), 'receiver.mjs');
  await writeFile(file, code);
  const { isFromForgePay } = await import(pathToFileURL(file).href);
  const header = signWebhook('whsec_example', '{"id":"evt_1"}', new Date());
  expect(isFromForgePay('{"id":"evt_1"}', header, 'whsec_example')).toBe(true);
  expect(isFromForgePay('{"id":"evt_2"}', header, 'whsec_example')).toBe(false);
  const old = signWebhook('whsec_example', '{}', new Date(Date.now() - 600_000));
  expect(isFromForgePay('{}', old, 'whsec_example')).toBe(false);

  await page.getByRole('link', { name: 'API reference' }).click();
  await expect(page.getByRole('article', { name: 'POST /webhooks' })).toBeVisible();
  const spec = await page.request.get('/api/v1/openapi.json');
  expect((await spec.json()).openapi).toBe('3.1.0');
});
