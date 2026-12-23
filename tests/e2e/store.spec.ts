import { expect, test } from '@playwright/test';
import { checkPage, logIn } from './helpers.ts';

const STORE = 'http://localhost:3001';

test('buy tea at the demo store, then refund it in ForgePay', async ({ page, context }) => {
  test.setTimeout(120_000);
  // The shopper cannot choose the price, whatever their browser sends.
  const cheat = await page.request.post(`${STORE}/api/checkout`, {
    data: {
      cartKey: crypto.randomUUID(),
      items: [{ id: 'brass-kettle', quantity: 1, price: 1 }],
      name: 'X',
      email: 'x@example.test',
    },
  });
  expect(cheat.status()).toBe(400);
  // Nobody can announce a payment without the signing secret.
  const forged = await page.request.post(`${STORE}/api/webhooks`, {
    headers: { 'ForgePay-Signature': `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}` },
    data: { id: 'evt_x', type: 'payment.succeeded', data: {} },
  });
  expect(forged.status()).toBe(400);

  await page.goto(STORE);
  await checkPage(page);
  await page.getByRole('button', { name: 'Add Masala chai to the basket' }).click();
  await page.getByRole('button', { name: 'One Masala chai more' }).click();
  await page.getByRole('button', { name: 'Add Clay cups to the basket' }).click();
  await page.reload(); // the basket is remembered
  await expect(page.getByText('2 × Masala chai')).toBeVisible();
  await page.getByLabel('Your name').fill('');
  await page.getByRole('button', { name: 'Pay ₹1,147.00' }).click();
  await expect(page.getByText('Enter your name')).toBeVisible();
  await checkPage(page);
  const buyer = `diya-${Date.now()}@example.test`;
  await page.getByLabel('Your name').fill('Diya');
  await page.getByLabel('Email').fill(buyer);
  await page.getByRole('button', { name: 'Pay ₹1,147.00' }).click();

  // On ForgePay's page: change your mind, come back, and pay from the order.
  await expect(page.getByRole('heading', { name: 'Choose how to pay' })).toBeVisible();
  await expect(page.getByText('2 × Masala chai, 1 × Clay cups')).toBeVisible();
  await page.getByRole('link', { name: 'Cancel and return to Chai Kart' }).click();
  await expect(page.getByRole('heading', { name: 'Waiting for your payment' })).toBeVisible();
  await checkPage(page);
  const orderPage = page.url();
  await page.getByRole('button', { name: 'Pay ₹1,147.00' }).click();
  await page.getByRole('button', { name: 'Card', exact: true }).click();
  await page.getByLabel('Test card B').check();
  await page.getByRole('button', { name: 'Pay ₹1,147.00' }).click();
  await expect(page.getByText('The card was declined.')).toBeVisible();
  await page.getByLabel('Test card A').check();
  await page.getByRole('button', { name: 'Pay ₹1,147.00' }).click();
  await page.getByRole('link', { name: 'Return to Chai Kart' }).click();

  await expect(page.getByRole('heading', { name: 'Paid and packed' })).toBeVisible();
  const diary = page.getByRole('region', { name: 'Behind the scenes' });
  await expect(diary).toContainText('A payment failed. The card was declined.');
  await expect(diary.getByText(/packed parcel CK-/)).toHaveCount(1);
  await checkPage(page);

  // The merchant refunds it, and the shop hears about that by itself.
  const merchant = await context.newPage();
  await logIn(merchant, 'owner@chaikart.test', process.env.SEED_PASSWORD);
  await merchant.getByRole('link', { name: 'Transactions', exact: true }).click();
  await merchant.getByLabel(/Search/).fill(buyer);
  await expect(merchant.getByRole('row')).toHaveCount(3); // the heading and two payments
  await merchant
    .getByRole('row', { name: /Captured/ })
    .getByRole('link')
    .click();
  await merchant.getByRole('button', { name: 'Refund' }).click();
  await merchant.getByRole('button', { name: 'Refund ₹1,147.00' }).click();
  await expect(merchant.getByText('₹1,147.00 refunded')).toBeVisible();
  await page.goto(orderPage);
  await expect(page.getByRole('heading', { name: 'Refunded in full' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(diary).toContainText('Refund confirmed by webhook');
});

for (const width of [390, 1280]) {
  test(`the demo store fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(STORE);
    await page.getByRole('button', { name: 'Add Brass kettle to the basket' }).click();
    await checkPage(page);
    await page.goto(`${STORE}/orders/missing`);
    await expect(page.getByText('There is no such order.')).toBeVisible();
    await checkPage(page);
  });
}
