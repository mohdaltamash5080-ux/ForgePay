import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { checkPage, signUp } from './helpers.ts';

/** Creates a checkout from the dashboard and opens it as the customer would. */
async function openCheckout(page: Page, amount: string, description: string) {
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: 'New test payment' }).click();
  await page.getByLabel('Amount in INR').fill(amount);
  await page.getByLabel('What is it for?').fill(description);
  await page.getByRole('button', { name: 'Create checkout' }).click();
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Open checkout' }).click();
  const checkout = await popup;
  await expect(checkout.getByRole('heading', { name: 'Choose how to pay' })).toBeVisible();
  return checkout;
}

test('pay, follow, refund, search and export', async ({ page }) => {
  await signUp(page, 'Omar Khan', 'Kettle House');
  await expect(page.getByText('No payments yet')).toBeVisible();

  // The customer is declined, then pays another way.
  const checkout = await openCheckout(page, '1,250.50', 'Copper kettle');
  await expect(checkout.getByText('₹1,250.50').first()).toBeVisible();
  await checkPage(checkout);
  await checkout.getByRole('button', { name: 'Card', exact: true }).click();
  await checkout.getByLabel('Test card B').check();
  await checkout.getByRole('button', { name: 'Pay ₹1,250.50' }).click();
  await expect(checkout.getByText('The card was declined.')).toBeVisible();
  await checkout.getByLabel('Test card A').check();
  await checkout.getByRole('button', { name: 'Pay ₹1,250.50' }).click();
  await expect(checkout.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
  await checkPage(checkout);
  await checkout.getByRole('link', { name: 'View receipt' }).click();
  await expect(checkout.getByText('Receipt from Kettle House')).toBeVisible();
  await checkPage(checkout);

  // The dashboard catches up without a reload.
  const numbers = page.getByRole('region', { name: 'Payments in this period' });
  await expect(numbers).toContainText('₹1,250.50', { timeout: 10_000 });
  await expect(numbers).toContainText('50%');

  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  await page.getByLabel('Status').selectOption('CAPTURED');
  await expect(page.getByRole('row')).toHaveCount(2);
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export CSV' }).click();
  const csv = await readFile(await (await download).path(), 'utf8');
  expect(csv.trim().split('\r\n')).toHaveLength(2);
  expect(csv).toContain('1250.50');

  await page.getByRole('table').getByRole('link', { name: 'Omar Khan' }).click();
  await expect(page.getByRole('region', { name: 'What happened' })).toContainText('Authorised');
  await page.getByRole('button', { name: 'Refund' }).click();
  await page.getByLabel('Amount in INR').fill('9999');
  await expect(page.getByText('At most ₹1,250.50 can be refunded')).toBeVisible();
  await page.getByLabel('Amount in INR').fill('250.50');
  await page.getByLabel('Reason (optional)').fill('Dented lid');
  await checkPage(page);
  await page.getByRole('button', { name: 'Refund ₹250.50' }).click();
  await expect(page.getByText('₹250.50 refunded')).toBeVisible();
  await expect(page.getByText('Partly refunded').first()).toBeVisible();

  await page.getByRole('link', { name: 'Refunds', exact: true }).click();
  await expect(page.getByText('Dented lid')).toBeVisible();
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await expect(page.getByRole('table')).toContainText('₹1,000.00');
  await page.getByLabel('Search name or email').fill('nobody');
  await expect(page.getByText('Nobody matches that search')).toBeVisible();
});

test('a slow payment waits, can be cancelled, and is refunded in full', async ({ page }) => {
  await signUp(page, 'Sara Dutta', 'Slow Shop');
  const checkout = await openCheckout(page, '99', 'Postcard');
  await checkout.getByLabel('Test UPI: slow@sandbox').check();
  await checkout.getByRole('button', { name: 'Pay ₹99.00' }).click();
  await expect(checkout.getByRole('heading', { name: 'Waiting for confirmation' })).toBeVisible();
  await checkout.reload();
  await checkout.getByRole('button', { name: 'Cancel and pay another way' }).click();
  await checkout.getByLabel('Test UPI: success@sandbox').check();
  await checkout.getByRole('button', { name: 'Pay ₹99.00' }).click();
  await expect(checkout.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
  await checkout.goto('/checkout#broken');
  await expect(checkout.getByText('This checkout link does not work')).toBeVisible();

  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  await page.getByRole('table').getByRole('link').first().click();

  // Hold the answer back until the page has refreshed with the refund in it.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/refunds', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    await released;
    await route.fulfill({ response });
  });
  await page.getByRole('button', { name: 'Refund' }).click();
  await page.getByRole('button', { name: 'Refund ₹99.00' }).click();
  await expect(page.getByText('No reason given')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Refunding…' })).toBeVisible();
  await expect(page.getByText('Up to ₹99.00 can go back')).toBeVisible();
  await expect(page.getByText('can be refunded')).toHaveCount(0);

  release();
  await expect(page.getByText('₹99.00 refunded')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('settings change what customers see', async ({ page }) => {
  await signUp(page, 'Vikram Rao', 'Old Name');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Websites customers may return to').fill('http://unsafe.example');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText(/Use an address like/)).toBeVisible();
  await page.getByLabel('Business name').fill('Rao Records');
  await page.getByLabel('Checkout colour').fill('#0a7f5a');
  await page.getByLabel('Websites customers may return to').fill('https://rao.example');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  const checkout = await openCheckout(page, '10', 'Single');
  await expect(checkout.getByText('Rao Records').first()).toBeVisible();
  await expect(checkout.getByRole('button', { name: 'Pay ₹10.00' })).toHaveCSS(
    'background-color',
    'rgb(10, 127, 90)',
  );
});

const PUBLIC = ['/', '/docs', '/docs/api', '/login', '/register', '/forgot-password'];
const DASHBOARD = [
  '',
  '/payments',
  '/refunds',
  '/customers',
  '/analytics',
  '/payment-links',
  '/api-keys',
  '/webhooks',
  '/settings',
];

for (const theme of ['light', 'dark'] as const) {
  test(`every page is accessible and fits phone and desktop: ${theme}`, async ({ page }) => {
    test.setTimeout(180_000);
    await signUp(page, 'Asha Pillai', 'Asha Books');
    const home = page.url();
    const checkout = await openCheckout(page, '20', 'Bookmark');
    await checkout.getByRole('button', { name: 'Pay ₹20.00' }).click();
    await expect(checkout.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
    await checkout.close();
    await page.emulateMedia({ colorScheme: theme });

    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      for (const path of [...DASHBOARD.map((path) => home + path), ...PUBLIC, '/account']) {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.locator('.animate-pulse')).toHaveCount(0);
        await checkPage(page);
      }
      await page.goto(`${home}/payments`);
      await page.getByRole('table').getByRole('link', { name: 'Asha Pillai' }).click();
      await expect(page.getByRole('region', { name: 'What happened' })).toBeVisible();
      await checkPage(page);
    }
  });
}
