# What could come next

Nothing here is promised. It is the order in which the work would help most.

**Accounts**

1. An email service, which opens sign-up and password reset on the hosted demo
2. Making two-step login compulsory for administrators
3. Inviting colleagues, and more detailed roles, such as "may view but not refund"
4. A warning by email after a login from a new device

**Payments**

1. Disputes with evidence from the merchant, and webhooks about them
2. Approving large refunds by a second person
3. Payment links with a quantity, or an amount the customer chooses
4. Currencies with no or three decimal places, such as JPY and KWD
5. Saved customers, subscriptions and invoices, in the sandbox

**Developers**

1. The SDK on npm, and one for Python
2. A command that sends webhooks to a developer's own computer
3. An email when ForgePay switches a failing webhook off

**Running it**

1. Reconciliation of recent payments only, for merchants with a long history
2. Error alerts and measurements over time, instead of only a health page
3. Separate worker processes, and backups that are tested by restoring them

**Real money** needs the steps in [security.md](security.md#before-real-money) first.
