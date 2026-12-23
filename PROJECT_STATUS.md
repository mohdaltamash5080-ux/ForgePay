# Project status

Last updated: 23 December 2026

| Phase                                | State          |
| ------------------------------------ | -------------- |
| 1. Plan                              | Done, approved |
| 2. Foundation and authentication     | Done, approved |
| 3. Payment engine and ledger         | Done, approved |
| 4. Dashboard and hosted checkout     | Done, approved |
| 5. API keys, webhooks, payment links | Done, approved |
| 6. SDK and demo store                | Done, approved |
| 7. Admin and analytics               | Done, approved |
| 8. Hardening and documentation       | Done, approved |
| 9. Deployment preparation            | Done, approved |

## Phase 9: what changed

- **The demo store can run online,** on Vercel with a database of its own. It wakes a sleeping ForgePay while the shopper is still choosing, limits purchases and forgets them after 30 days.
- **One secret instead of two** connects the store to ForgePay, so there is less to copy and to get wrong.
- **The demo shop can be opened by anyone.** Its settings are fixed, its webhooks go only to a practice address, and what visitors make stops working after a day.
- **The home page leads to both,** and a paid order in the store leads back to ForgePay.
- **The brief was checked line by line.** See [docs/brief-check.md](docs/brief-check.md).

Fixed afterwards: while a full refund was being sent, the refund window briefly said "At most ₹0.00 can be refunded". The refund itself was correct. A browser test now covers it.

New files: `docs/brief-check.md`, `packages/db/prisma/migrations/20261223060000_shared_demo`, `packages/seed/src/demo-secrets.ts`, `apps/store/src/lib/demo-secrets.ts`, `apps/store/src/app/api/wake/route.ts`, `apps/store/vercel.json`, `apps/web/src/components/demo-links.tsx`, `apps/api/test/shared-demo.test.ts`.

Changed: `packages/webhooks`, `packages/seed`, `packages/engine/src/maintenance.ts`, `packages/contracts/src/index.ts`, the API's key, merchant and settings routes, the store's server and pages, the home, settings and payment link pages, `render.yaml`, `turbo.json` and the documents.

## Phase 8: what changed

- **Security review:** nine weaknesses found and fixed. [docs/security.md](docs/security.md#what-the-review-found) lists them, together with what is still not protected. It was the author's own review, not an independent one.
- **The administrator has a separate password,** and must have logged in within the last 12 hours to use the admin pages.
- **Content security policy** on the website and the demo store. Tests try to run foreign scripts and confirm that they are blocked.
- **Strange input is refused politely.** Zero bytes, broken text and impossible dates used to cause server errors.
- **Webhook history is deleted after 90 days.**
- **Direct callers can no longer invent an address** to avoid the rate limits, once `PROXY_SECRET` is set.
- **Two-step login** with an authenticator app and recovery codes, and changing a password while logged in.
- **One-click demo** that opens the shared demo shop. It is switched off on the live site until its owner decides otherwise.
- **Shared accounts are protected,** so that one visitor cannot lock out or watch the others.
- **Failing webhooks switch themselves off** after 5 days without a success, and the dashboard says why.
- **Closed sign-up says so at once,** instead of after filling in the form.
- **Documents:** architecture, payments, database, security and a roadmap, with diagrams.
- **Main journeys pass in Firefox and WebKit** on GitHub, next to Chrome.

## Checks run

| Check                          | Result                   |
| ------------------------------ | ------------------------ |
| Payment rule tests             | 7 passed                 |
| Database tests                 | 15 passed                |
| Payment engine tests           | 40 passed                |
| Webhook tests                  | 53 passed                |
| SDK tests                      | 14 passed                |
| Demo store tests               | 10 passed                |
| API tests                      | 117 passed               |
| Background job tests           | 5 passed                 |
| Browser journeys (Chrome)      | 24 passed                |
| Lint, formatting, type check   | Clean                    |
| Production build               | Succeeds                 |
| Dependency audit (every level) | No known vulnerabilities |

The browser journeys include automated accessibility checks (WCAG 2.1 A and AA rules) on 23 pages, in light and dark, at 390 and 1280 pixels wide, and on the checkout, receipt, payment link page, main dialogs and demo store. Automated checks find only part of all accessibility problems.

The safety rules were also removed one at a time, to confirm that a test fails without them: the payment link limit, sharing events between workers, sending each webhook once, the webhook limit, and blocking private addresses.

These ran against PostgreSQL 16 and Redis 7 installed directly, in Chrome.

GitHub Actions runs all of these on every push, with the services from `docker-compose.yml`, and repeats the main journeys in Firefox and WebKit. The first WebKit run found a real fault, now fixed: the demo store scrolled sideways on phones.

## Decisions

- **Pages are made for each visit, not in advance,** because the security policy needs a new number every time. That costs a little speed, so the site runs in Singapore, next to the API.
- **The website proves itself to the API through the address it calls.** The rules in `next.config.ts` can change the address of a passed-on call, but not its headers. The API removes it before anything is logged.
- **Without `ADMIN_PASSWORD`, the administrator gets a random password that nobody knows.** A forgotten setting then locks people out instead of letting them in.
- **A password chosen in the app survives a restart.** The hosted demo prepares its accounts at every start, so it remembers which setting it last applied and acts only when that changes.
- **A webhook is switched off only after ForgePay has also given up on an event.** One bad moment after a quiet week is not enough.
- **GitHub Actions are fixed to exact versions,** so that a changed action cannot run in this project unnoticed.

- **A dispute holds its amount,** so the same money can never be refunded and disputed. Refunds and the dispute lock the payment, and a database rule backs this up.
- **A lost dispute is a ledger reversal, not a refund,** because the business did not agree to it. The payment's status stays as it was.
- **Risk flags block nothing.** They can be wrong, so a person decides, and suspending is a separate step.
- **Administrators cannot open a business's own dashboard.** They see figures and records, but cannot act as the business.
- **The worker puts its timetable back if Redis loses it.** Free Redis plans keep nothing after a restart.

- **The SDK's types are written by hand,** so it needs nothing else installed. A test compares each one with the API's own rules.
- **The SDK sends the same idempotency key on every automatic retry,** and gives the key back if it still fails.
- **The SDK is not on npm.** Publishing needs an npm account and a decision that the name and interface will last.
- **The demo store never reads ForgePay's tables or settings.** It could run anywhere.
- **The store trusts nobody about being paid.** Not the browser that comes back, only a signed webhook or ForgePay's own answer, and only for the right amount and currency.
- **The seed script keeps return addresses that people added in Settings.** Before, each restart of the hosted demo reset them.

- **The database is the record of what must be sent; Redis only wakes the worker.** If Redis loses a job, a check every 15 seconds finds it.
- **Webhooks can arrive twice, but are never silently lost.** Receivers skip repeats by event ID. No system can promise exactly once over a network.
- **Webhooks never reach private networks.** Addresses are checked when saved and again when connecting, using the very address that was checked. Redirects are not followed.
- **Replacing a signing secret works at once,** with no overlap. Refused webhooks are tried again, so nothing is lost while a merchant updates their server.
- **A new webhook does not receive old events.**
- **A payment link's limit counts pending payments,** because they may still succeed.
- **Visitors to a payment link cannot change a saved customer's name,** because anyone can type any email address.
- **Public keys can only read** what every customer at the checkout already sees.
- **The API reference is generated** from the rules that check requests. A test compares real answers with it.

- **Receipts use the browser's own "Save as PDF".** A PDF made on the server would need special fonts for the rupee sign and Indian scripts.
- **The checkout offers a list of test options instead of card fields,** so nobody can type a real card number.
- **Merchant logos are not supported yet.** Uploads need file storage, so checkout shows the business's initial in its chosen colour.
- **Amounts in different currencies are never added together.** The overview shows one currency at a time.
- **Days follow the viewer's own time zone.** 01:30 in India counts as that Indian day.
- **Components live in `apps/web`,** built on Radix like shadcn/ui, instead of a separate `packages/ui`. Nothing else uses them yet.

- **The provider is never called inside a database transaction.** A payment is saved as pending, then charged, then updated. A slow provider blocks nobody, and a crash between steps can be repaired.
- **A timeout is not a failure.** The money may have moved, so the payment stays pending until the provider confirms or cancels it.
- **The provider cancels before ForgePay expires a payment.** A payment can never be expired here while it succeeds there.
- **Capture is automatic.** Authorised and captured are both recorded, one straight after the other. Manual capture is not offered.
- **The sandbox provider keeps its own tables** (`sandbox_charges`, `sandbox_refunds`), so reconciliation compares independent records. The database now has 28 tables.
- **Queued email is encrypted** in Redis, because it can contain password reset links.
- **Stricter than Phase 2:** a second payment for an order cannot even start while one is open.
- **Login tokens are random strings, not JWTs,** so a session can be ended at once.
- **Login is refused when Redis is down.** Otherwise password guessing would be unlimited.
- **Two dependency overrides** in `pnpm-workspace.yaml` patch vulnerabilities in packages Prisma pulls in.

## Known limitations

- Members can issue refunds, just as owners can. Only owners can change settings.
- CSV exports stop after about 100,000 rows.
- Only owners can change API keys and webhooks. Members can create payment links.
- Disputes do not send webhooks, and businesses cannot send evidence.
- A payment can be disputed once.
- Two-step login is optional, for administrators too.
- Administrators are made by the seed script or in the database, not in the browser.
- The demo store takes 100 purchases an hour from everyone together, so one visitor could use them all up.
- Visitors of the shared demo see what others typed there, also after it stopped working.
- Nobody gets an email when ForgePay switches off a failing webhook. The dashboard shows it.
- Payment links have one fixed price. Customers cannot choose a quantity.
- While the free demo sleeps, webhooks wait until it wakes up.
- Only currencies with two decimal places are supported: INR, USD, EUR and GBP.
- Reconciliation checks every past payment on each run. That suits a demo, but a large merchant would need a date range.
- Raw SQL is not covered by the merchant-scoped client and must filter by merchant itself.
- On the live demo, per-address rate limits can be avoided by calling the API directly, until `PROXY_SECRET` is set. Per-account limits still apply.

## Trial deployment

Live at https://forgepay.vercel.app since 22 December 2026, with the demo store at https://forgepay-store.vercel.app since 23 December 2026.

Tested on the live sites on 23 December 2026, with pretend money: a ₹349 purchase at the store, the signed webhook that marked it as paid, the payment in the demo shop, a full refund, and the store learning of the refund. The live administrator pages have not been checked yet.

`render.yaml` and `docs/deployment.md` describe a free demo on Vercel, Render and Neon. To make that possible:

- The background jobs moved to `packages/jobs`, so the API can run them itself when `RUN_WORKER=true`.
- Without `SMTP_URL`, sign-up and password reset close with a clear message instead of failing silently.
- Demo data is allowed in production only with `ALLOW_DEMO_DATA=true`.

How to close the remaining gap in the rate limits is described in `docs/deployment.md`.

## Files changed in Phase 8

New:

- `docs`: `architecture.md`, `payments.md`, `database.md`, `security.md`, `roadmap.md`, `images`
- `apps/api/src/middleware/entrance.ts`, `apps/web/src/proxy.ts`, `apps/web/vercel.json`
- `apps/api/test`: `entrance.test.ts`, `hostile-input.test.ts`; `tests/e2e/security.spec.ts`

Changed:

- `apps/api`: `app.ts`, `config.ts`, `middleware/session.ts`, `package.json`
- `apps/web`: `next.config.ts`, `src/app/layout.tsx`; `apps/store/next.config.ts`
- `packages/engine/src`: `maintenance.ts`, `paging.ts`; `packages/contracts/src/dashboard.ts`; `packages/seed/src/seed.ts`
- `.env.example`, `scripts/create-env.mjs`, `render.yaml`, `turbo.json`, `tsconfig.base.json`, `package.json`, `playwright.config.ts`, `.github/workflows/ci.yml`
- The tests, `README.md` and `docs/deployment.md`

Added afterwards, for account security and failing webhooks:

- `packages/db/prisma/migrations/20261223010000_account_security`: new columns on users and webhooks
- `apps/api/src/lib/totp.ts`, `apps/api/src/modules/auth/two-factor.ts`, `apps/api/test/account.test.ts`
- `apps/web/src/app/account/login-security.tsx`, `components/demo-button.tsx`, `lib/use-login-options.ts`
- Changed: the auth routes and service, `packages/webhooks`, `packages/contracts`, `packages/seed`, `packages/sdk/src/types.ts`, and the login, sign-up, home and webhook pages
