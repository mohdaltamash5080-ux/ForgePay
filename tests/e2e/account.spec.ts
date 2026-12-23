import { expect, test } from '@playwright/test';
import { totpCode, totpStep } from '../../apps/api/src/lib/totp.ts';
import { checkPage, linkFromEmail, logIn, signUp } from './helpers.ts';

// The second test goes on with the account of the first. Signing up again would
// go over the ten new accounts an hour that one visitor may make.
test.describe.configure({ mode: 'serial' });
let priya = { email: '', password: '' };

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
  priya = { email, password: newPassword };
});

test('change the password, then add and remove a second login step', async ({ page }) => {
  const newPassword = 'one more long passphrase';
  const { email, password } = priya;
  await logIn(page, email, password);
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await page.goto('/account');

  await page.getByRole('button', { name: 'Change password' }).click();
  await page.getByLabel('Current password').fill(password);
  await page.getByLabel('New password').fill(newPassword);
  await checkPage(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed.')).toBeVisible();

  await page.getByRole('button', { name: 'Set up' }).click();
  await page.getByLabel('Your password').fill(newPassword);
  await page.getByRole('button', { name: 'Continue' }).click();
  await checkPage(page);
  await page.getByText('Type the key in instead').click();
  const secret = (await page.locator('details code').innerText()).replaceAll(' ', '');
  const code = (offset: number) => totpCode(secret, totpStep(new Date()) + offset);
  await page.getByLabel('Six-digit code').fill(code(0));
  await page.getByRole('button', { name: 'Switch on' }).click();
  const codes = page.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem');
  const recoveryCode = await codes.first().innerText();
  await checkPage(page);
  await page.getByRole('button', { name: 'I have saved them' }).click();
  await expect(page.getByText('On. Your password alone')).toBeVisible();

  await page.getByRole('button', { name: 'Log out', exact: true }).click();
  await logIn(page, email, newPassword);
  await page.getByLabel('Code from your authenticator app').fill('123');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Enter the code')).toBeVisible();
  await checkPage(page);
  await page.getByLabel('Code from your authenticator app').fill(code(1));
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();

  await page.goto('/account');
  await page.getByRole('button', { name: 'Switch off' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Password').fill(newPassword);
  await dialog.getByLabel(/recovery code/).fill(recoveryCode);
  await dialog.getByRole('button', { name: 'Switch off' }).click();
  await expect(page.getByText('Off. Add a code from your phone')).toBeVisible();
});

test('visitors open the shared demo with one click, but cannot change its login', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Explore the demo shop' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await page.goto('/account');
  await expect(page.getByText('Many visitors share this demo account')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Change password' })).toHaveCount(0);
  await checkPage(page);
});

test('a site without email says that sign-up is closed', async ({ page }) => {
  await page.route('**/auth/options', (route) =>
    route.fulfill({ json: { data: { signUp: false, demo: true } } }),
  );
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'New accounts are closed here' })).toBeVisible();
  await checkPage(page);
  await page.goto('/login');
  await expect(page.getByText('New accounts are closed on this demo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create an account' })).toHaveCount(0);
});
