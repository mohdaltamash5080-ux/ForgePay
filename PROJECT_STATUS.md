# Project status

Last updated: 23 December 2026

| Phase                                | State                 |
| ------------------------------------ | --------------------- |
| 1. Plan                              | Done, approved        |
| 2. Foundation and authentication     | Done, approved        |
| 3. Payment engine and ledger         | Done, approved        |
| 4. Dashboard and hosted checkout     | Done, approved        |
| 5. API keys, webhooks, payment links | Done, approved        |
| 6. SDK and demo store                | Done, approved        |
| 7. Admin and analytics               | Done, awaiting review |
| 8. Hardening and documentation       | Next                  |
| 9. Deployment preparation            | Trial demo live       |

## Phase 7: what works

- **Platform overview:** figures and a chart for all businesses together, the busiest ones, and what needs attention.
- **Merchants:** search, details, and suspending with a reason that the business sees. Suspending stops payments, API keys, payment links and changes.
- **Simulated disputes:** an administrator plays the customer's bank. The money is held while a dispute is open. If the customer wins, it leaves the business's balance through the ledger.
- **Risk flags:** three rules run every minute: many failed payments by one customer, a payment far above the usual, and many refunds in a day. A person decides each one.
- **Audit log:** search by person, business or kind.
- **System health:** database, Redis, worker, job queues, webhooks, and a comparison of the payments with the ledger and the provider.
- **Merchant analytics:** each period beside the one before it, the busiest hours, and why payments fail.

## Checks run

| Check                            | Result                   |
| -------------------------------- | ------------------------ |
| Payment rule tests               | 7 passed                 |
| Database tests                   | 15 passed                |
| Payment engine tests             | 39 passed                |
| Webhook tests                    | 52 passed                |
| SDK tests                        | 14 passed                |
| Demo store tests                 | 8 passed                 |
| API tests                        | 88 passed                |
| Background job tests             | 5 passed                 |
| Browser journeys                 | 18 passed                |
| Lint, formatting, type check     | Clean                    |
| Production build                 | Succeeds                 |
| Dependency audit (high or worse) | No known vulnerabilities |

The browser journeys include automated accessibility checks (WCAG 2.1 A and AA rules) on 23 pages, in light and dark, at 390 and 1280 pixels wide, and on the checkout, receipt, payment link page, main dialogs and demo store. Automated checks find only part of all accessibility problems.

The safety rules were also removed one at a time, to confirm that a test fails without them: the payment link limit, sharing events between workers, sending each webhook once, the webhook limit, and blocking private addresses.

These ran against PostgreSQL 16 and Redis 7 installed directly, in Chrome.

GitHub Actions runs all of these on every push, with the services from `docker-compose.yml`. Other browsers have not been tested.

## Decisions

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
- There is no second login step (2FA) for administrators.
- Administrators are made by the seed script or in the database, not in the browser.
- The demo store runs only on your own computer so far. `docs/deployment.md` lists what hosting it needs.
- The demo store has no limit on how many orders one visitor can start.
- Webhook history is never deleted, so it grows without limit.
- A webhook that keeps failing is not switched off by itself.
- Payment links have one fixed price. Customers cannot choose a quantity.
- While the free demo sleeps, webhooks wait until it wakes up.
- Only currencies with two decimal places are supported: INR, USD, EUR and GBP.
- Reconciliation checks every past payment on each run. That suits a demo, but a large merchant would need a date range.
- Raw SQL is not covered by the merchant-scoped client and must filter by merchant itself.
- On the live demo, per-address rate limits can be avoided by calling the API directly. Per-account limits still apply.
- There is no content security policy on the website yet (Phase 8).

## Trial deployment

Live at https://forgepay.vercel.app since 22 December 2026.

`render.yaml` and `docs/deployment.md` describe a free demo on Vercel, Render and Neon. To make that possible:

- The background jobs moved to `packages/jobs`, so the API can run them itself when `RUN_WORKER=true`.
- Without `SMTP_URL`, sign-up and password reset close with a clear message instead of failing silently.
- Demo data is allowed in production only with `ALLOW_DEMO_DATA=true`.

The remaining gap in the rate limits is described in `docs/deployment.md`.

## Files changed in Phase 7

New:

- `packages/contracts/src/admin.ts`, and in `packages/engine/src`: `disputes.ts`, `risk.ts`, `platform.ts`
- `packages/db/prisma/migrations/20261223000000_admin`
- `packages/queue/src/monitor.ts`, `packages/queue/src/names.ts`, `packages/seed/src/admin.ts`
- `apps/web/src/app/admin`, and `analytics` in the merchant dashboard
- `apps/web/src/components`: `app-shell`, `dispute`, `figures`, `table`
- `apps/api/test/admin.test.ts`, `tests/e2e/admin.spec.ts`

Changed:

- `packages/engine/src`: `dashboard`, `ledger`, `reconciliation`, `index`; `packages/core/src/refund-rules.ts`
- `packages/contracts/src`: `index`, `dashboard`; `packages/jobs`; `packages/queue/src/index.ts`; `packages/seed/src/seed.ts`
- `apps/api/src`: `server.ts`, `deps.ts`, `lib/errors.ts`, and the admin, auth and merchant routes
- `apps/web/src`: the dashboard frame, overview, payment page and account page; `components/status.tsx`; `lib`: `session`, `use-change`, `use-pages`. `list-panel` and `volume-chart` moved to `components`.
- The tests and the docs

The database gains a suspension date and reason, the disputed amount of a payment, notes on risk flags, and rules for disputes.
