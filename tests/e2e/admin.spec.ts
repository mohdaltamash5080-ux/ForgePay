import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { checkPage, logIn } from './helpers.ts';

const API = 'http://localhost:4000/api';
const { SEED_PASSWORD, ADMIN_PASSWORD } = process.env;
const seeded = (page: Page, email: string) =>
  logIn(page, email, email.startsWith('admin@') ? ADMIN_PASSWORD : SEED_PASSWORD);
const open = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click();

/** Pays at Chai Kart through the public API, as its server and a customer would. */
async function pay(request: APIRequestContext, email: string, instrument: string) {
  const server = (path: string, data: object) =>
    request.post(`${API}/v1${path}`, {
      headers: {
        Authorization: `Bearer ${process.env.DEMO_SECRET_KEY}`,
        'Idempotency-Key': crypto.randomUUID(),
      },
      data,
    });
  const customer = { email };
  const order = await (
    await server('/orders', { amount: 49900, currency: 'INR', customer })
  ).json();
  const session = await server('/checkout/sessions', { orderId: order.data.id });
  const { hash } = new URL((await session.json()).data.url);
  const paid = await request.post(`${API}/checkout/pay`, {
    headers: { Authorization: `Checkout ${hash.slice(1)}` },
    data: { instrument },
  });
  return (await paid.json()).data.payment.id as string;
}

test('suspend a business, and bring it back', async ({ page, browser }) => {
  await seeded(page, 'admin@forgepay.test');
  await expect(page.getByRole('heading', { name: 'Platform', exact: true })).toBeVisible();
  await open(page, 'Merchants');
  await page.getByLabel('Name, email or ID').fill('book bazaar');
  await page.getByRole('link', { name: 'Book Bazaar' }).click();
  await page.getByRole('button', { name: 'Suspend' }).click();
  await page.getByRole('button', { name: 'Suspend business' }).click();
  await expect(page.getByText('Say why, so others understand')).toBeVisible();
  await page.getByLabel('Reason').fill('Checking a complaint');
  await checkPage(page);
  await page.getByRole('button', { name: 'Suspend business' }).click();
  await expect(page.getByText('Reason: Checking a complaint')).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await seeded(other, 'owner@bookbazaar.test');
  await expect(other.getByText('Reason: Checking a complaint')).toBeVisible();
  await other.goto('/admin');
  await expect(other.getByText('Page not found')).toBeVisible();

  await page.getByRole('button', { name: 'Reactivate' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reactivate' }).click();
  await expect(page.getByText('Book Bazaar can take payments again')).toBeVisible();
  await page.getByRole('link', { name: 'See what happened here' }).click();
  await expect(page.getByText('Merchant suspended').first()).toBeVisible();
  await expect(page.getByText('reason: Checking a complaint').first()).toBeVisible();
});

test('open a dispute, decide it, and follow the money', async ({ page, browser, request }) => {
  const paymentId = await pay(request, 'dispute@example.test', 'card_success');
  await seeded(page, 'admin@forgepay.test');
  await open(page, 'Disputes');
  await page.getByRole('button', { name: 'Simulate a dispute' }).click();
  await page.getByLabel('Payment ID').fill(paymentId);
  await page.getByLabel('What the customer says').selectOption('NOT_RECEIVED');
  await checkPage(page);
  await page.getByRole('button', { name: 'Open dispute' }).click();
  await expect(page.getByText('Dispute opened')).toBeVisible();

  const merchant = await (await browser.newContext()).newPage();
  await seeded(merchant, 'owner@chaikart.test');
  await expect(merchant.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await merchant.goto(`${merchant.url().split('?')[0]}/payments/${paymentId}`);
  await expect(merchant.getByRole('region', { name: 'Dispute' })).toContainText('It is held');
  await expect(merchant.getByRole('button', { name: 'Refund' })).toHaveCount(0);
  await checkPage(merchant);

  await page.getByRole('button', { name: `Decide the dispute about ${paymentId}` }).click();
  await page.getByRole('button', { name: 'The customer' }).click();
  await expect(page.getByText('Dispute decided')).toBeVisible();
  await expect(merchant.getByText(/^Lost dispute,/)).toBeVisible({ timeout: 15_000 });
});

test('repeated failures raise a risk flag that a person decides', async ({ page, request }) => {
  test.setTimeout(150_000);
  const customer = `cards-${Date.now()}@example.test`;
  const failed = [];
  for (let i = 0; i < 5; i++) failed.push(await pay(request, customer, 'card_declined'));
  await seeded(page, 'admin@forgepay.test');
  await open(page, 'Risk flags');
  const flag = page.getByRole('listitem').filter({ hasText: failed[4] });
  await expect(flag).toBeVisible({ timeout: 90_000 });
  await flag.getByRole('button', { name: /Review/ }).click();
  await page.getByLabel('Your note').fill('Typing mistake, spoke to the customer');
  await page.getByRole('button', { name: 'Nothing wrong' }).click();
  await expect(flag).toContainText('Decision: Typing mistake');

  await open(page, 'System health');
  await expect(page.getByText(/Last seen/)).toBeVisible();
  await page.getByRole('button', { name: 'Compare records now' }).click();
  await expect(page.getByText(/ledger and provider agreed/)).toBeVisible({ timeout: 30_000 });
});

for (const theme of ['light', 'dark'] as const) {
  test(`the admin pages are accessible and fit phone and desktop: ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: theme });
    await seeded(page, 'admin@forgepay.test');
    await expect(page.getByRole('heading', { name: 'Platform', exact: true })).toBeVisible();
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      for (const path of ['', '/merchants', '/disputes', '/risk', '/audit', '/health']) {
        await page.goto(`/admin${path}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.locator('.animate-pulse')).toHaveCount(0);
        await checkPage(page);
      }
    }
  });
}
