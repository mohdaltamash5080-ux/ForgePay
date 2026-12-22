import { expect, test } from '@playwright/test';
import { linkFromEmail, logIn, signUp } from './helpers.ts';

test('sign up, log in, end another session and reset the password', async ({ page, browser }) => {
  const newPassword = 'a brand new passphrase';

  await page.goto('/register');
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 12 characters')).toBeVisible();

  const email = await signUp(page, 'Priya Shah', 'Priya Prints');
  const phone = await (await browser.newContext()).newPage();
  await logIn(phone, email);
  await expect(phone.getByRole('heading', { name: 'Overview' })).toBeVisible();

  await page.getByRole('link', { name: 'Priya Shah' }).click();
  await expect(page.getByRole('heading', { name: 'Priya Shah' })).toBeVisible();
  await page.getByRole('button', { name: 'Log out all other devices' }).click();
  await page.getByRole('button', { name: 'Log out other devices' }).click();
  await expect(page.getByRole('button', { name: /^Log out Chrome/ })).toHaveCount(0);
  await phone.reload();
  await expect(phone).toHaveURL(/\/login$/);

  await phone.goto('/forgot-password');
  await phone.getByLabel('Email').fill(email);
  await phone.getByRole('button', { name: 'Send reset link' }).click();
  await expect(phone.getByRole('status')).toContainText('reset link');
  await phone.goto(await linkFromEmail(phone.request, email, 'Reset'));
  await phone.getByLabel('New password').fill(newPassword);
  await phone.getByRole('button', { name: 'Change password' }).click();
  await expect(phone.getByRole('heading', { name: 'Password changed' })).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  await logIn(page, email, newPassword);
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});
