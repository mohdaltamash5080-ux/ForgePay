# How ForgePay is built

ForgePay is one repository with four applications and a set of shared packages. This page shows how they fit together and why.

```mermaid
flowchart TB
  customer([Customer]) --> store[Merchant's shop<br/>apps/store is an example]
  customer --> web
  merchant([Merchant]) --> web
  admin([Administrator]) --> web
  store -- "secret key, through the SDK" --> api

  subgraph forgepay [ForgePay]
    web["Website<br/>Next.js, apps/web"] -- "passes on /api calls" --> api["API<br/>Express, apps/api"]
    api --> pg[(PostgreSQL<br/>the record of everything)]
    api -- "wakes up" --> redis[(Redis<br/>job queues, rate limits)]
    redis --> worker["Worker<br/>BullMQ, apps/worker"]
    worker --> pg
    api --> sandbox["Sandbox provider<br/>a pretend payment company"]
    worker --> sandbox
  end

  worker -- "signed webhooks" --> store
```

## The parts

| Part                 | What it does                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------- |
| `apps/web`           | Landing page, dashboard, admin pages, checkout, payment links and documentation                               |
| `apps/api`           | Three doors: `/api/v1` for merchants' servers, `/api/checkout` for customers, `/api/internal` for the website |
| `apps/worker`        | Webhooks, email, expiry, risk checks, clean-up and reconciliation                                             |
| `apps/store`         | A separate demo shop. It knows ForgePay only through the SDK                                                  |
| `packages/engine`    | The payment rules that touch the database: orders, payments, refunds, disputes, ledger                        |
| `packages/core`      | The payment rules that need no database, so they are easy to read and test                                    |
| `packages/providers` | What ForgePay needs from any payment company, the sandbox, and three disabled adapters                        |
| `packages/webhooks`  | Signing, safe sending, retries and history                                                                    |
| `packages/contracts` | The shape of every request and answer, shared by the API, the website and the API reference                   |
| `packages/db`        | Tables, database rules and the client that keeps merchants apart                                              |
| `packages/sdk`       | The library merchants install                                                                                 |

## Choices worth knowing

**PostgreSQL is the only record. Redis can be lost.** Redis makes things happen quickly, but no payment, refund or webhook exists only there. If it is wiped, a check every 15 seconds finds unfinished payments and unsent webhooks in the database, and the worker puts its own timetable back. Two smaller things are lost: the counts behind the rate limits, which start again from zero, and any email still waiting to be sent, which has to be asked for again.

**The browser only talks to the website.** The website passes API calls on. That keeps the login cookie on one address, where other sites cannot use it.

**The same rules describe and check the API.** A request is checked by a Zod schema. The API reference is made from that schema, and a test compares real answers with it. The documentation cannot quietly become wrong.

**Merchants are kept apart three times.** Requests look up the merchant through the login or key. The database client then adds that merchant to every query by itself. Foreign keys include the merchant, so even a mistake in the code cannot link two merchants' records.

**One API process can do everything.** With `RUN_WORKER=true` the API also does the worker's jobs. Free hosting needs that. A busy site would run them apart, and could run several of each: every job may safely run twice, and workers share events by locking them.

## Adding a real payment company

`packages/providers/src/types.ts` lists the four things ForgePay asks of a provider: charge, look up, cancel and refund. Razorpay, Cashfree and Stripe have adapters that refuse every call. Building one needs that company's credentials and documentation, its own hosted page for card details, and the reviews listed in [security.md](security.md#before-real-money). Until then live mode stays off.
