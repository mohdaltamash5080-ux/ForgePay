# Security

ForgePay is a simulator. It has no PCI DSS certification, no RBI approval and no independent security review. This page says what is protected, how, and what is not. The review behind it was done by the author, with automated tests, on 23 December 2026.

## What is protected

| Danger                                             | Protection                                                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Someone guesses passwords                          | Argon2id hashes. Limits per visitor, per account, and per both. Login is refused if the limits cannot be counted                 |
| Someone finds out who has an account               | The same answer, in the same time, whether or not an account exists                                                              |
| A stolen password                                  | Two-step login with an authenticator app. Each code works once, and ten wrong tries in an hour are the limit                     |
| A stolen database                                  | Passwords, sessions, API keys and email links are stored as hashes. Webhook secrets are encrypted                                |
| A visitor misuses the shared demo shop             | Its settings are fixed, its webhooks go only to a practice address, and what visitors make stops working after a day             |
| A visitor takes over the shared demo account       | Its password and login settings cannot be changed, and visitors cannot see each other's sessions                                 |
| A stolen login cookie                              | Scripts cannot read it, it is sent only over HTTPS, and people can end sessions. Admin pages need a login from the last 12 hours |
| Another website acts for a logged-in person (CSRF) | A SameSite cookie, a check of where the request came from, and a token on every change                                           |
| Text that turns into a script (XSS)                | React escapes text. A content security policy with a one-time number refuses scripts that are not ours                           |
| One merchant sees another's data                   | Scoped database client, foreign keys that include the merchant, and tests that try it                                            |
| A customer changes the price                       | The checkout sends no amount. The order's price cannot change, by a database rule                                                |
| A secret key ends up in a web page                 | The API sends no CORS headers for it, and the SDK refuses to run there                                                           |
| Webhooks aimed at private servers (SSRF)           | Only https. The address is checked when saved and again when connecting. Redirects are not followed                              |
| A false or repeated webhook                        | HMAC-SHA256 over the time and the body, five minutes of tolerance, and an ID to skip repeats                                     |
| Customers sent to a false website after paying     | Return addresses must be on the merchant's own list                                                                              |
| A formula hidden in an exported CSV file           | Cells that start like a formula are made harmless                                                                                |
| Secrets in the logs                                | Cookies, keys and tokens are removed before a line is written                                                                    |
| Someone covers their tracks                        | The database refuses to change or delete audit entries and ledger entries                                                        |
| Weaknesses in other people's code                  | Every push checks dependencies and scans for committed secrets. GitHub Actions are fixed to exact versions                       |

Real card numbers, CVVs and UPI PINs are never asked for. There is no field to type one in.

## What the review found

These were found and fixed in Phase 8:

1. **The administrator shared a password with the demo accounts.** Anyone given the demo login could have suspended businesses. The administrator now has their own.
2. **Direct calls to the API could invent a visitor address** and so avoid the limits per visitor. The website now proves itself with a secret, once `PROXY_SECRET` is set. See [deployment.md](deployment.md#visitor-addresses-and-rate-limits).
3. **Zero bytes, broken emoji and dates from the year 1 caused server errors.** They are refused at the entrance. A test sends such input to the pages, filters and forms of the API.
4. **Time zones written as "+05:30" gave wrong totals,** because PostgreSQL reads the sign the other way round. Only names are accepted now.
5. **The website had no content security policy.**
6. **Webhook history was kept for ever.** It is deleted after 90 days.
7. **An administrator's login lasted up to 30 days.** It lasts 12 hours for the admin pages.
8. **A dependency had a critical warning** (`proxy-addr`, GHSA-jqcg-44mw-7w3h), published during this phase. ForgePay does not use the affected part, and was updated the same day.
9. **A form could put a password in the page's address.** If someone pressed the button before a slow page was ready, the browser sent the form by itself. Buttons now wait for the page, and forms never use the address. A failed test on WebKit led to this one.

## What is not protected

- Two-step login is a choice. Nobody has to use it, not even an administrator.
- Whoever loses both their phone and their recovery codes cannot get in alone. The administrator can, by changing `ADMIN_PASSWORD` on the server.
- A login from a new device sends no warning.
- Members of a business can issue refunds. There is no limit or second approval.
- Webhook secrets and queued email are encrypted with `APP_SECRET`. Whoever has both that and the database can read them.
- The audit log keeps IP addresses without an end date.
- Whatever visitors type in the shared demo, others can read, and rude names stay visible in lists. The demo store suggests an invented shopper for that reason.
- The demo runs on shared free hosting with no guarantee, and with accounts that visitors share.
- The website allows styles written into the page, because charts and dialogs need them. Styles cannot run code.

## Before real money

Live mode is off, and live keys are refused. Turning it on would need at least:

- a contract with an authorised payment provider, using its own hosted page for card details
- legal advice on payment regulation in each country, such as the RBI's rules in India
- an independent penetration test and a PCI DSS assessment of the right scope
- two-step login for everyone with access to money, approval for large refunds, and separate live credentials
- monitoring with someone on call, tested backups, and a plan for incidents

## Reporting a problem

Please report a weakness privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. If that button is missing, open an issue that says only that you have something to report, without the details. Never include real personal data.
