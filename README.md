# ForgePay

A payment gateway simulator for developers. It is a portfolio project that runs on simulated money only.

**Status: Phase 5 of 9 (API keys, webhooks and payment links) is complete.** Merchants can take, follow and refund simulated payments in the browser or through the API, hear about them through signed webhooks, and share payment links. The SDK, demo store and admin pages are not built yet. See [PROJECT_STATUS.md](PROJECT_STATUS.md). There is a trial demo at https://forgepay.vercel.app.

ForgePay has no PCI DSS certification, RBI approval or production sign-off. Do not use it for real payments.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.12 or newer, [pnpm](https://pnpm.io/installation) 10, and [Docker Desktop](https://www.docker.com/products/docker-desktop/). On Windows, WSL 2 is recommended.

```bash
pnpm install         # download the libraries
pnpm env:create      # create .env with random secrets, and print the demo password
pnpm services:up     # start PostgreSQL, Redis and the Mailpit inbox in Docker
pnpm db:generate     # generate the database client
pnpm db:migrate      # create the tables
pnpm db:seed         # add demo accounts and 120 past payments
pnpm dev             # start the website, the API and the worker
```

| What             | Where                              |
| ---------------- | ---------------------------------- |
| Website          | http://localhost:3000              |
| Email inbox      | http://localhost:8025              |
| API health check | http://localhost:4000/health/ready |

### Make a payment

Log in as `owner@chaikart.test`, press **New test payment** on the overview page and open the checkout. Pay as the customer, and watch the dashboard update by itself.

The same works from a second terminal, through the public API:

```bash
pnpm demo:checkout                 # prints a checkout link to open
pnpm demo:payment                  # pays, then refunds part of it
pnpm demo:payment card_declined    # a payment that fails
pnpm demo:payment upi_pending      # one that takes about 20 seconds
pnpm reconcile                     # compare payments, ledger and provider
```

`pnpm demo:payment` lists every test way to pay. `pnpm reconcile` skips payments changed in the last minute.

To stop, press Ctrl+C, then run `pnpm services:down`. Your data is kept.

### Demo accounts

They all use the password printed by `pnpm env:create`, which is also `SEED_PASSWORD` in `.env`.

| Email                   | Role                   |
| ----------------------- | ---------------------- |
| `admin@forgepay.test`   | Platform administrator |
| `owner@chaikart.test`   | Owner of Chai Kart     |
| `member@chaikart.test`  | Member of Chai Kart    |
| `owner@bookbazaar.test` | Owner of Book Bazaar   |

## The public API

The guide and the full reference are part of the website: http://localhost:3000/docs. The machine-readable version is at http://localhost:3000/api/v1/openapi.json, and works in Swagger and Postman. Both are built from the same rules that check real requests.

| Request                                            | Purpose                                           |
| -------------------------------------------------- | ------------------------------------------------- |
| `POST /api/v1/orders`                              | Create an order                                   |
| `GET /api/v1/orders/:id`                           | Read an order                                     |
| `POST /api/v1/checkout/sessions`                   | Start a checkout for an order                     |
| `GET /api/v1/checkout/config`                      | Read the shop's name and colour with a public key |
| `GET /api/v1/payments`, `/:id`                     | List or read payments                             |
| `POST /api/v1/refunds`, `GET /:id`                 | Refund a payment, or read a refund                |
| `POST` and `GET /api/v1/payment-links`, `GET /:id` | Create, list or read payment links                |
| `POST` and `GET /api/v1/webhooks`                  | Create or list webhooks                           |

Create keys on the dashboard's **API keys** page. Chai Kart also has a ready-made one, `DEMO_SECRET_KEY` in `.env`.

### Try webhooks without a server

On the **Webhooks** page, create one with the address `https://sandbox.forgepay.test/recover` and press **Send test event**. It fails twice and then works, after about a minute. `/ok`, `/fail` and `/timeout` do what they say.

To receive them on your own computer, use an address such as `http://localhost:3001/webhooks`. That is allowed only while `WEBHOOKS_ALLOW_PRIVATE=true`, which is refused in production.

## Check the code

```bash
pnpm lint            # code problems
pnpm format:check    # formatting
pnpm typecheck       # type errors
pnpm test            # database and API tests (needs services:up)
pnpm audit:deps      # known vulnerabilities in dependencies
```

The browser tests cover whole journeys, plus accessibility and layout in light and dark, on phone and desktop sizes. They run the production build. Stop `pnpm dev` first, then:

```bash
pnpm exec playwright install chromium   # once
pnpm build
pnpm test:e2e
```

Tests create and drop their own databases, named `forgepay_test_*`. They never touch your development data.

## How the code is organised

```text
apps/web              Next.js website
apps/api              Express API
apps/worker           Background jobs: webhooks, email, expiry, sweeps, reconciliation
packages/core         Payment states, refund and ledger rules (no database)
packages/engine       Orders, payments, refunds, ledger and reconciliation
packages/providers    Provider interface, sandbox, and three disabled adapters
packages/webhooks     Signing, safe sending, retries and delivery history
packages/queue        Job definitions and encryption for queued email
packages/seed         Demo accounts and payments
packages/db           Prisma schema, migrations and merchant scoping
packages/contracts    Input rules and response types shared by website and API
tests/e2e             Browser tests
```

Folders for the SDK and demo store will be added in Phase 6.

## Common problems

- **"Port is already allocated"**: another program is using 5432, 6379, 3000 or 4000. Stop it, or change the port in `docker-compose.yml` and `.env`.
- **"Too many attempts"** while testing by hand: the rate limits are doing their job. Clear them with `docker compose exec redis redis-cli flushdb`.
- **Password authentication failed for "forgepay"**: `.env` was recreated after the database. To start again, run `docker compose down -v` (this deletes your local data), then repeat the steps from `pnpm services:up`.
