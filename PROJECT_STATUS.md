# Project status

Last updated: 22 December 2026

| Phase                                | State                 |
| ------------------------------------ | --------------------- |
| 1. Plan                              | Done, approved        |
| 2. Foundation and authentication     | Done, approved        |
| 3. Payment engine and ledger         | Done, approved        |
| 4. Dashboard and hosted checkout     | Done, awaiting review |
| 5. API keys, webhooks, payment links | Next                  |
| 6. SDK and demo store                | Not started           |
| 7. Admin and analytics               | Not started           |
| 8. Hardening and documentation       | Not started           |
| 9. Deployment preparation            | Trial demo prepared   |

## Phase 4: what works

- **Overview:** payment volume, success rate, successful, failed, pending and refunded totals, a volume chart, payment methods and recent transactions. It refreshes every five seconds.
- **Transactions:** search, filters by date, status and method, and CSV export of exactly what is filtered.
- **Transaction details:** the route the payment took, its ledger entries, and full or part refunds.
- **Refunds and customers** pages, with what each customer has paid after refunds.
- **Settings:** business name, checkout colour, and the websites customers may return to.
- **Hosted checkout:** order summary, merchant branding, simulated UPI, card and net banking, waiting, success, failure and expiry states.
- **Receipts** that print or save as PDF from the browser.
- **Landing page** with a live example of what each test payment does.
- **Light and dark themes,** loading, empty and error states, toasts and confirmation dialogs.

## Checks run

| Check                            | Result                   |
| -------------------------------- | ------------------------ |
| Payment rule tests               | 7 passed                 |
| Database tests                   | 15 passed                |
| Payment engine tests             | 26 passed                |
| API tests                        | 60 passed                |
| Background job tests             | 3 passed                 |
| Browser journeys                 | 8 passed                 |
| Lint, formatting, type check     | Clean                    |
| Production build                 | Succeeds                 |
| Dependency audit (high or worse) | No known vulnerabilities |

The browser journeys include automated accessibility checks (WCAG 2.1 A and AA rules) on 11 pages, in light and dark, at 390 and 1280 pixels wide, and on the checkout and receipt. Automated checks find only part of all accessibility problems.

These ran against PostgreSQL 16 and Redis 7 installed directly, in Chrome.

**Not yet run:** `docker compose up`, because Docker was not available in the build environment (only the file's syntax was checked), and the GitHub Actions workflow, which needs a repository. Other browsers have not been tested. Prisma's migration engine ran from its npm build of the same version, because the usual download site was blocked.

## Decisions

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
- Events are saved but not delivered. Webhooks arrive in Phase 5.
- API keys can only be created by the demo data script until Phase 5.
- Only currencies with two decimal places are supported: INR, USD, EUR and GBP.
- Reconciliation checks every past payment on each run. That suits a demo, but a large merchant would need a date range.
- Raw SQL is not covered by the merchant-scoped client and must filter by merchant itself.
- `TRUST_PROXY_HOPS` must be set for the real hosting set-up in Phase 9, or IP-based limits could be tricked.
- There is no content security policy on the website yet (Phase 8).

## Trial deployment (prepared, not live)

`render.yaml` and `docs/deployment.md` describe a free demo on Vercel, Render and Neon. To make that possible:

- The background jobs moved to `packages/jobs`, so the API can run them itself when `RUN_WORKER=true`.
- Without `SMTP_URL`, sign-up and password reset close with a clear message instead of failing silently.
- Demo data is allowed in production only with `ALLOW_DEMO_DATA=true`.

It was rehearsed in production mode with an empty database. It has not run on the real hosts.

## Files changed in Phase 4

New:

- `apps/web/src/app/dashboard`, `apps/web/src/app/checkout`, `apps/web/src/app/test-bench.tsx`
- `apps/web/src/components`: `dialog`, `providers`, `range-filter`, `search-box`, `status`, `theme-switch`
- `apps/web/src/lib`: `brand`, `date-range`, `format`, `session`, `theme`, `theme-script`, `use-filters`, `use-pages`
- `apps/api/src/modules/merchants/dashboard-routes.ts`, `apps/api/src/lib/csv.ts`, `apps/api/test/dashboard.test.ts`
- `packages/engine/src/dashboard.ts`, `packages/engine/src/paging.ts`, `packages/contracts/src/dashboard.ts`
- `scripts/demo-checkout.mjs`, `tests/e2e/helpers.ts`, `tests/e2e/payments.spec.ts`

Changed:

- `apps/web`: `next.config.ts`, `package.json`, and in `src` the home, login and account pages, `layout.tsx`, `globals.css`, `components/ui.tsx`, `lib/api.ts`
- `apps/api/src`: `lib/crypto.ts`, `lib/idempotency.ts`, `modules/merchants/routes.ts`, `modules/v1/routes.ts`
- `packages/engine/src`: `checkout.ts`, `index.ts`, `payments.ts`; `packages/contracts/src`: `index.ts`, `payments.ts`
- `tests/e2e/account.spec.ts`, `package.json`, `pnpm-lock.yaml` and the docs

There are no database changes in this phase.
