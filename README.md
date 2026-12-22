# ForgePay

A payment gateway simulator for developers. It is a portfolio project that runs on simulated money only.

**Status: Phase 4 of 9 (dashboard and checkout) is complete.** Merchants can take, follow and refund simulated payments in the browser or through the API. API key management, webhook delivery and payment links are not built yet. See [PROJECT_STATUS.md](PROJECT_STATUS.md).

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

Send `Authorization: Bearer <key>`. Every POST also needs an `Idempotency-Key` header: any text that is unique to that request. Sending the same request again with the same key returns the first answer instead of doing the work twice.

| Request                          | Purpose                                                |
| -------------------------------- | ------------------------------------------------------ |
| `POST /api/v1/orders`            | Create an order                                        |
| `GET /api/v1/orders/:id`         | Read an order                                          |
| `POST /api/v1/checkout/sessions` | Start a checkout for an order                          |
| `GET /api/v1/payments`           | List payments (`status`, `orderId`, `limit`, `cursor`) |
| `GET /api/v1/payments/:id`       | Read a payment, its history and its refunds            |
| `POST /api/v1/refunds`           | Refund all or part of a payment                        |
| `GET /api/v1/refunds/:id`        | Read a refund                                          |

Amounts are whole numbers in the smallest unit: `49900` is INR 499.00. Chai Kart's demo key is `DEMO_SECRET_KEY` in `.env`. Until Phase 5 this is the only way to get a key.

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
apps/worker           Background jobs: email, expiry, sweeps, reconciliation
packages/core         Payment states, refund and ledger rules (no database)
packages/engine       Orders, payments, refunds, ledger and reconciliation
packages/providers    Provider interface, sandbox, and three disabled adapters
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
