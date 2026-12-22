# Project status

Last updated: 22 December 2026

| Phase                                | State                 |
| ------------------------------------ | --------------------- |
| 1. Plan                              | Done, approved        |
| 2. Foundation and authentication     | Done, approved        |
| 3. Payment engine and ledger         | Done, approved        |
| 4. Dashboard and hosted checkout     | Done, approved        |
| 5. API keys, webhooks, payment links | Done, awaiting review |
| 6. SDK and demo store                | Next                  |
| 7. Admin and analytics               | Not started           |
| 8. Hardening and documentation       | Not started           |
| 9. Deployment preparation            | Trial demo live       |

## Phase 5: what works

- **API keys:** secret and public keys with permissions. Secret keys are shown once. Keys can be replaced, with the old one working for a day or a week longer, or revoked at once.
- **Webhooks:** nine kinds of event, signed with HMAC-SHA256. Failed ones are tried up to 8 times over about 15 hours, then marked "Gave up". The dashboard shows every attempt and can send one again.
- **Practice webhook addresses** that succeed, fail, recover or never answer, so nobody needs a server to try them.
- **Payment links** with a fixed price, and optionally a last day and a limit on the number of payments.
- **Public API:** payment links, webhooks and a checkout configuration route for public keys.
- **Documentation** at `/docs`, an API reference at `/docs/api`, and `openapi.json`.

## Checks run

| Check                            | Result                   |
| -------------------------------- | ------------------------ |
| Payment rule tests               | 7 passed                 |
| Database tests                   | 15 passed                |
| Payment engine tests             | 31 passed                |
| Webhook tests                    | 52 passed                |
| API tests                        | 72 passed                |
| Background job tests             | 4 passed                 |
| Browser journeys                 | 10 passed                |
| Lint, formatting, type check     | Clean                    |
| Production build                 | Succeeds                 |
| Dependency audit (high or worse) | No known vulnerabilities |

The browser journeys include automated accessibility checks (WCAG 2.1 A and AA rules) on 16 pages, in light and dark, at 390 and 1280 pixels wide, and on the checkout, receipt, payment link page and main dialogs. Automated checks find only part of all accessibility problems.

The safety rules were also removed one at a time, to confirm that a test fails without them: the payment link limit, sharing events between workers, sending each webhook once, the webhook limit, and blocking private addresses.

These ran against PostgreSQL 16 and Redis 7 installed directly, in Chrome.

GitHub Actions runs all of these on every push, with the services from `docker-compose.yml`. Other browsers have not been tested.

## Decisions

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

## Files changed in Phase 5

New:

- `packages/webhooks`
- `packages/contracts/src/developers.ts`, `packages/contracts/src/openapi.ts`, `packages/engine/src/links.ts`
- `packages/db/prisma/migrations/20261222020000_webhook_delivery`
- `apps/api/src/modules/developers`, `apps/api/test/developers.test.ts`
- `apps/web/src/app/docs`, `apps/web/src/app/pay`, and `api-keys`, `webhooks` and `payment-links` in the dashboard
- `apps/web/src/components`: `code-block`, `confirm-dialog`, `copy-value`, `merchant-mark`
- `apps/web/src/lib`: `site`, `use-change`
- `tests/e2e/developers.spec.ts`

Changed:

- `apps/api/src`: `server.ts`, `config.ts`, `deps.ts`, `lib/errors.ts`, `lib/idempotency.ts`, `middleware/api-key.ts`, and the checkout, merchant and v1 routes
- `apps/web`: `next.config.ts`, and in `src` the home page, checkout, dashboard menu, `components/status.tsx`, `lib/api.ts` and `lib/use-pages.ts`
- `apps/worker/src`, `packages/jobs`, `packages/queue`, `packages/seed`
- `packages/engine/src`: `context`, `index`, `orders`, `payments`, `present`; `packages/contracts/src`: `index`, `payments`
- `packages/db`: `schema.prisma`, `src/ids.ts`, `src/index.ts`
- `.env.example`, `turbo.json`, `pnpm-lock.yaml`, the tests and the docs

The database gains two columns on `webhook_deliveries`: when an attempt is due, and when it was started.
