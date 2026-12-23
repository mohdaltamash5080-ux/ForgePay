import AxeBuilder from '@axe-core/playwright';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025';
export const PASSWORD = 'correct horse battery';

/** Reads the newest matching email from the local inbox and returns its link. */
export async function linkFromEmail(request: APIRequestContext, to: string, subject: string) {
  let link = '';
  await expect(async () => {
    const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
    const list = await (await request.get(`${MAILPIT}/api/v1/search?query=${query}`)).json();
    const message = await request.get(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`);
    link = (await message.json()).Text.match(/http\S+#token=\S+/)[0];
  }).toPass({ timeout: 10_000 });
  return link;
}

export async function logIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

/** Registers a new business owner through the real screens and logs in. */
export async function signUp(page: Page, name: string, business: string) {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
  await page.goto('/register');
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Business name').fill(business);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
  await page.goto(await linkFromEmail(page.request, email, 'Verify'));
  await page.getByRole('button', { name: 'Verify my email' }).click();
  await expect(page.getByText('Your email address is verified.')).toBeVisible();
  await logIn(page, email);
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  return email;
}

/** Fails if the page breaks common accessibility rules or scrolls sideways. */
export async function checkPage(page: Page) {
  // Text that is still fading in or out has no colour of its own to judge yet.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const problems = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`);
  expect(problems, `Accessibility on ${page.url()}`).toEqual([]);
  // Names what sticks out, so that a failure on GitHub can be understood from here.
  const tooWide = await page.evaluate(() => {
    const { scrollWidth } = document.documentElement;
    if (scrollWidth <= window.innerWidth) return [];
    const wide = [...document.querySelectorAll('body *')]
      .map((element) => ({ element, right: element.getBoundingClientRect().right }))
      .filter(({ right }) => right > window.innerWidth + 1)
      .map(({ element, right }) => `${element.tagName}.${element.className} to ${right}px`);
    return [`the page is ${scrollWidth}px wide`, ...wide.slice(0, 12)];
  });
  expect(tooWide, `Sideways scrolling on ${page.url()}`).toEqual([]);
}
