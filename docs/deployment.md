# Deployment: free trial demo

The website runs on Vercel. The API and Redis run on Render, described in `render.yaml`. PostgreSQL runs on Neon, because a Render workspace gets only one free database.

This is a sandbox demo. It must not be presented as a service that takes real payments.

## What the free plan means

- The API sleeps after 15 minutes without visitors, and the next visitor waits about a minute.
- While it sleeps, nothing happens in the background. Unpaid payments are expired after it wakes.
- Redis keeps nothing across restarts. That is safe here: payments live in PostgreSQL, and a regular sweep replaces lost timers.
- There is no email service yet, so sign-up and password reset are closed. Visitors use demo accounts.

## Settings

| Setting           | Where  | Value                                                                  |
| ----------------- | ------ | ---------------------------------------------------------------------- |
| `API_ORIGIN`      | Vercel | The API's address. Read when the site is built                         |
| `WEB_ORIGIN`      | Render | The website's exact address                                            |
| `DATABASE_URL`    | Render | Neon's direct connection string, not the pooled one                    |
| `APP_SECRET`      | Render | Generated. Changing it logs nobody out, but breaks open checkout links |
| `SEED_PASSWORD`   | Render | Generated. The password for the demo accounts                          |
| `ALLOW_DEMO_DATA` | Render | `true` only on a demo                                                  |
| `RUN_WORKER`      | Render | `true` when there is no separate worker                                |
| `SMTP_URL`        | Render | Optional. Opens sign-up once an email service exists                   |

Render's free plan blocks the usual email ports (25, 465 and 587), so an email service must accept another port, such as 2525.

## Order of work

1. Create the Vercel project with `apps/web` as its root directory, to learn its address.
2. Create a Neon project in Singapore and copy its direct connection string.
3. Create the Render services from `render.yaml`, entering `DATABASE_URL` and `WEB_ORIGIN`.
4. Set `API_ORIGIN` on Vercel to the API's address and deploy the website.
5. Check that login, checkout and refunds work, and that rate limits see the visitor's real IP address. Adjust `TRUST_PROXY_HOPS` if they do not.

## Visitor addresses and rate limits

A request passes through Vercel, Cloudflare and Render before it reaches the API, so `TRUST_PROXY_HOPS` is 4. This was measured on the live site. Measure it again if the hosting changes.

Known gap: someone who calls the Render address directly can invent a visitor address and so avoid the per-address limits. The limit of 50 login attempts per hour for each account still applies. Closing the gap needs a shared secret between the website and the API, which is planned for Phase 8.

## Webhooks on the free plan

Webhooks are sent by the same process as the API. While Render has it asleep, nothing is sent. Waiting deliveries are kept in the database and go out when the API wakes up.

## The demo store

The store is not part of the hosted demo yet. It is a normal Next.js site in `apps/store`, and needs these settings:

| Setting                   | Value                                                             |
| ------------------------- | ----------------------------------------------------------------- |
| `FORGEPAY_URL`            | `https://forgepay.vercel.app`                                     |
| `FORGEPAY_SECRET_KEY`     | A secret key with access to orders and payments                   |
| `FORGEPAY_WEBHOOK_SECRET` | The signing secret of a webhook to `<store address>/api/webhooks` |
| `STORE_URL`               | The store's own address, also listed in ForgePay's Settings       |
| `STORE_DATABASE_URL`      | A PostgreSQL database. The store makes its own tables.            |
