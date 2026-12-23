# How a payment works

## From basket to parcel

```mermaid
sequenceDiagram
  autonumber
  actor C as Customer
  participant S as Shop's server
  participant F as ForgePay
  participant P as Provider (sandbox)

  C->>S: Pay for this basket
  Note over S: Works out the price itself
  S->>F: Create order (secret key, idempotency key)
  S->>F: Start checkout
  F-->>S: Checkout address
  S-->>C: Go there
  C->>F: Choose a way to pay
  F->>F: Save payment as PENDING
  F->>P: Charge
  P-->>F: Approved
  F->>F: CAPTURED, ledger entries and event, all saved together
  F-->>C: Payment successful
  F->>S: Webhook payment.succeeded, signed
  Note over S: Checks signature, amount and repeats
  S->>S: Pack the parcel
  C->>S: Comes back
  S-->>C: Paid and packed
```

The price is never taken from the browser, and coming back to the shop proves nothing. Only the webhook, or asking ForgePay, does.

## The states of a payment

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> AUTHORISED: provider approves
  PENDING --> FAILED: provider declines
  PENDING --> CANCELLED: customer cancels
  PENDING --> EXPIRED: 15 minutes pass
  AUTHORISED --> CAPTURED: at once
  AUTHORISED --> CANCELLED
  AUTHORISED --> EXPIRED
  CAPTURED --> PARTIALLY_REFUNDED: part refund
  CAPTURED --> REFUNDED: full refund
  PARTIALLY_REFUNDED --> REFUNDED
```

Any other step is refused twice: by `packages/core/src/payment-states.ts`, and by a trigger in the database. A test compares the two.

## When the connection breaks

The dangerous moment is between asking the provider for money and hearing the answer. ForgePay therefore works in three steps:

1. Save the payment as pending. This is a short transaction.
2. Ask the provider. No transaction is open, so a slow provider blocks nobody.
3. Save the answer.

If the server stops after step 2, the payment is still pending. The worker finds it, asks the provider what happened, and finishes step 3. A timeout is never treated as a failure, because the money may have moved.

When time runs out, the provider cancels first. Only then does ForgePay mark the payment expired. The other order could leave a payment that is expired here but paid there.

## Why nobody pays twice

| Danger                                    | What stops it                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| A double click, or two tabs               | The order is locked, and the database allows one open or successful payment |
| The shop repeats a request after an error | The idempotency key returns the first answer                                |
| Two refunds at the same moment            | Each one reserves its amount under a lock before the provider is asked      |
| A refund and a dispute for the same money | A dispute holds its amount, and a database rule checks the total            |
| A payment link's last place is sold twice | The link is locked, and pending payments count                              |

## The ledger

Every movement of money is written twice, as a debit and an equal credit.

| What happened | Held by the provider | Owed to the merchant |
| ------------- | -------------------- | -------------------- |
| Payment       | Debit                | Credit               |
| Refund        | Credit               | Debit                |
| Lost dispute  | Credit               | Debit                |

The database refuses entries that do not balance, and refuses to change or delete any entry. Once a night, reconciliation compares three separate records: the payment, the ledger and the provider's own books. It reports differences and never repairs them by itself.

## Webhooks

An event is saved in the same transaction as the change it describes, so neither can exist without the other. A worker then sends it. After a failure it waits 10 seconds, then four times longer each time, for up to 8 attempts over about 15 hours. If nothing at all arrives for 5 days, ForgePay switches the webhook off and says so on the dashboard.

An event can arrive twice, for example if a shop's answer is lost on the way back. Shops skip repeats by the event's ID.
