import { expect, test } from '@playwright/test';

// On a slow connection a visitor can type and press the button before the
// page's code arrives. The browser would then send the form by itself, with the
// password in the address.
test('a form cannot send a password before its page is ready', async ({ page }) => {
  await page.route('**/_next/static/**/*.js', (route) => route.abort());
  for (const path of ['/login', '/register']) {
    await page.goto(path);
    await page.getByLabel('Password').fill('not in the address');
    await page.getByLabel('Password').press('Enter');
    await page.waitForTimeout(500);
    expect(page.url()).not.toContain('password');
    await expect(page.locator('button[type=submit]')).toBeDisabled();
    await expect(page.locator('form')).toHaveAttribute('method', 'post');
  }
});
