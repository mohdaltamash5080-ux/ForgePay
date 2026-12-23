# ForgePay

A payment gateway simulator for developers. It is a portfolio project that runs on simulated money only.

![The dashboard, with payment volume, success rate and recent transactions](docs/images/dashboard.png)

Merchants take, follow and refund simulated payments in the browser or through an API, receive signed webhooks and share payment links. A small SDK does the same from JavaScript, and a separate demo store uses it. Platform administrators can suspend businesses, decide simulated disputes, review risk flags, read the audit log and check system health.

**Try it:** https://forgepay.vercel.app. Press **Explore the demo shop** to see the dashboard, or buy tea at the demo store, https://forgepay-store.vercel.app. It runs on free hosting, so the first page can take a minute to wake up. Sign-up is closed there, because it has no email service.

**Status:** all nine phases are complete. See [PROJECT_STATUS.md](PROJECT_STATUS.md).

ForgePay has no PCI DSS certification, RBI approval or production sign-off. Do not use it for real payments.

## What to look at

| Question                                         | Where                                                                                        |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| How do the parts fit together?                   | [docs/architecture.md](docs/architecture.md)                                                 |
| What happens during a payment, and if it breaks? | [docs/payments.md](docs/payments.md)                                                         |
| How is the data stored and protected?            | [docs/database.md](docs/database.md)                                                         |
| What is secure, and what is not?                 | [docs/security.md](docs/security.md)                                                         |
| Does it do what was asked?                       | [docs/brief-check.md](docs/brief-check.md)                                                   |
| How is it put online?                            | [docs/deployment.md](docs/deployment.md)                                                     |
| What is missing, and what could come next?       | [PROJECT_STATUS.md](PROJECT_STATUS.md#known-limitations), [docs/roadmap.md](docs/roadmap.md) |

It is built with TypeScript, Next.js, Express, PostgreSQL with Prisma, Redis with BullMQ, and Tailwind CSS.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.12 or newer, [pnpm](https://pnpm.io/installation) 10, and [Docker Desktop](https://www.docker.com/products/docker-desktop/). On Windows, WSL 2 is recommended.

```bash
pnpm install         # download the libraries
pnpm env:create      # create .env with random secrets, and print the passwords
pnpm services:up     # start PostgreSQL, Redis and the Mailpit inbox in Docker
pnpm db:generate     # generate the database client
pnpm db:migrate      # create the tables
pnpm db:seed         # add demo accounts and 120 past payments
pnpm dev             # start the website, the API, the worker and the demo store
```

| What             | Where                              |
| ---------------- | ---------------------------------- |
| Website          | http://localhost:3000              |
| Demo store       | http://localhost:3001              |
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

### Buy something at the demo store

![The demo store, with tea, a kettle and clay cups](docs/images/demo-store.png)

Open http://localhost:3001, put tea in the basket and pay. The order page shows, line by line, what the shop and ForgePay told each other. Then log in to ForgePay as `owner@chaikart.test`, refund that payment, and watch the shop find out.

The store is a separate application. It uses ForgePay only through the SDK, has its own tables, and reads only its own settings:

1. Its server works out the price and creates an order.
2. ForgePay returns a checkout, and the browser goes there.
3. The customer pays on ForgePay's page.
4. ForgePay sends a signed webhook.
5. The store checks the signature, the amount and the currency, and packs one parcel, even if the message arrives twice. If no message comes, it asks ForgePay itself.

### Protect an account

On the **Account** page anyone can change their password and add two-step login with an authenticator app. The demo accounts are shared, so theirs cannot be changed. Try it with an account of your own, or as the administrator.

### Look after the platform

Log in as `admin@forgepay.test`, with `ADMIN_PASSWORD` from `.env`. The demo data includes an open dispute and two risk flags to decide. Suspend Book Bazaar, log in as `owner@bookbazaar.test` in a private window to see what that business sees, then bring it back. Everything you do appears in the audit log.

### Demo accounts

The demo businesses are shared, so their settings are fixed and their webhooks go only to the practice address. To try those, sign up with an account of your own: on your computer, its email arrives at http://localhost:8025.

**Explore the demo shop**, on the home and login pages, opens Chai Kart without a password. `DEMO_LOGIN` in `.env` switches that button on or off.

`pnpm env:create` prints both passwords. They are also in `.env`. The administrator has a separate one, so that the demo password can be shared.

| Email                   | Role                   | Password         |
| ----------------------- | ---------------------- | ---------------- |
| `admin@forgepay.test`   | Platform administrator | `ADMIN_PASSWORD` |
| `owner@chaikart.test`   | Owner of Chai Kart     | `SEED_PASSWORD`  |
| `member@chaikart.test`  | Member of Chai Kart    | `SEED_PASSWORD`  |
| `owner@bookbazaar.test` | Owner of Book Bazaar   | `SEED_PASSWORD`  |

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

On the **Webhooks** page, create one with the address `https://sandbox.forgepay.test/recover` and press **Send test event**. It fails twice and then works, after about a minute. `/ok`, `/fail` and `/timeout` do what they say. A webhook that receives nothing for 5 days is switched off.

To receive them on your own computer, use an address such as `http://localhost:3001/webhooks`. That is allowed only while `WEBHOOKS_ALLOW_PRIVATE=true`, which is refused in production.

## The JavaScript SDK

`packages/sdk` is the library that other applications install. It has no dependencies. It is not on npm: building the website makes a package file, which the website then offers at `/forgepay-sdk.tgz`.

```bash
npm install https://forgepay.vercel.app/forgepay-sdk.tgz
```

See [packages/sdk/README.md](packages/sdk/README.md) for examples.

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
pnpm db:seed        # the store test logs in as a demo account
pnpm build
pnpm test:e2e
```

`pnpm test:e2e:others` repeats the main journeys in Firefox and WebKit, the engine of Safari. Install them first with `pnpm exec playwright install firefox webkit`.

Tests create and drop their own databases, named `forgepay_test_*`. They never touch your development data.

## How the code is organised

```text
apps/web              Next.js website
apps/store            Demo tea shop that uses ForgePay through the SDK
apps/api              Express API
apps/worker           Background jobs: webhooks, email, expiry, sweeps, reconciliation
packages/sdk          JavaScript library for merchants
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

## Common problems

- **The administrator's old password stopped working**, after an update: run `pnpm env:create` and `pnpm db:seed` again. The administrator now has a separate password.
- **The demo store says settings are missing**, after an update: run `pnpm env:create` and `pnpm db:seed` again. They only add what is new.
- **"Port is already allocated"**: another program is using 5432, 6379, 3000, 3001 or 4000. Stop it, or change the port in `docker-compose.yml` and `.env`.
- **"Too many attempts"** while testing by hand: the rate limits are doing their job. Clear them with `docker compose exec redis redis-cli flushdb`.
- **Password authentication failed for "forgepay"**: `.env` was recreated after the database. To start again, run `docker compose down -v` (this deletes your local data), then repeat the steps from `pnpm services:up`.
