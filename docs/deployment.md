# Deployment: free trial demo

The website runs on Vercel. The API and Redis run on Render, described in `render.yaml`. PostgreSQL runs on Neon, because a Render workspace gets only one free database.

This is a sandbox demo. It must not be presented as a service that takes real payments.

## What the free plan means

- The API sleeps after 15 minutes without visitors, and the next visitor waits about a minute.
- While it sleeps, nothing happens in the background. Unpaid payments are expired after it wakes.
- Redis keeps nothing across restarts. That is safe here: payments live in PostgreSQL, and a regular sweep replaces lost timers.
- There is no email service yet, so sign-up and password reset are closed. Visitors use demo accounts.

## Settings

| Setting           | Where  | Value                                                                                          |
| ----------------- | ------ | ---------------------------------------------------------------------------------------------- |
| `API_ORIGIN`      | Vercel | The API's address. Read when the site is built                                                 |
| `WEB_ORIGIN`      | Render | The website's exact address                                                                    |
| `DATABASE_URL`    | Render | Neon's direct connection string, not the pooled one                                            |
| `APP_SECRET`      | Render | Generated. Do not change it: open checkout links and stored webhook secrets would stop working |
| `SEED_PASSWORD`   | Render | Generated. The password for the demo accounts                                                  |
| `ADMIN_PASSWORD`  | Render | Generated. The administrator's own password. Never share it                                    |
| `PROXY_SECRET`    | Both   | Optional. See [below](#visitor-addresses-and-rate-limits)                                      |
| `ALLOW_DEMO_DATA` | Render | `true` only on a demo                                                                          |
| `DEMO_LOGIN`      | Render | `false`. Set to `true` to let anyone open the demo account. See [below](#one-click-demo)       |
| `RUN_WORKER`      | Render | `true` when there is no separate worker                                                        |
| `SMTP_URL`        | Render | Optional. Opens sign-up once an email service exists                                           |

Render's free plan blocks the usual email ports (25, 465 and 587), so an email service must accept another port, such as 2525.

## Order of work

1. Create the Vercel project with `apps/web` as its root directory, to learn its address.
2. Create a Neon project in Singapore and copy its direct connection string.
3. Create the Render services from `render.yaml`, entering `DATABASE_URL` and `WEB_ORIGIN`.
4. Set `API_ORIGIN` on Vercel to the API's address and deploy the website.
5. Check that login, checkout and refunds work, and that rate limits see the visitor's real IP address. Adjust `TRUST_PROXY_HOPS` if they do not.

## Visitor addresses and rate limits

A request passes through Vercel, Cloudflare and Render before it reaches the API, so `TRUST_PROXY_HOPS` is 4. This was measured on the live site. Measure it again if the hosting changes.

Without a further step, someone who calls the Render address directly can invent a visitor address and so avoid the limits per visitor. The limit of 50 login attempts per hour for each account still applies. `PROXY_SECRET` closes this gap: the website sends it with every call, and the API believes the visitor's address only when it is there.

1. Make a long random value, for example with `node -e "console.log(crypto.randomBytes(32).toString('hex'))"`.
2. Add it as `PROXY_SECRET` to the Render service, and wait until it is live.
3. Add the same value as `PROXY_SECRET` to the Vercel project, for Production, and deploy the website again. It is read when the site is built.

Keep this order. Between the two steps the limits treat all visitors of the website as one person, which is harmless for a few minutes. The other way round, every call from the website would answer "not found". To undo it, remove it from Vercel first.

## One-click demo

With `DEMO_LOGIN` set to `true`, the website shows an **Explore the demo shop** button. It opens Chai Kart as its owner, without a password. Think about this before switching it on:

- Every visitor works in the same shop. What one person writes, such as a payment link's title, the next one sees.
- Visitors can add webhooks, so they can make ForgePay send small messages to public addresses. Limits keep this low: ten webhooks, and 60 manual sends a minute.
- Nobody can change the account's password or lock others out, and the administrator can suspend the shop.

It is changed in `render.yaml`, because Render sets it from that file.

## If the administrator is locked out

Change `ADMIN_PASSWORD` on Render. At the next start the administrator gets that password, two-step login is switched off, and old logins end. A password chosen on the account page otherwise stays, whatever the setting says.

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
