# The database

ForgePay has 28 tables in PostgreSQL. The diagrams show the main columns; `packages/db/prisma/schema.prisma` has them all.

## People and access

Who may do what. Merchants own everything below, so later diagrams leave that line out.

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ verification_tokens : has
  merchants ||--o{ merchant_members : has
  users ||--o{ merchant_members : has
  merchants ||--o{ api_keys : has
  merchants |o--o{ audit_logs : has
  users |o--o{ audit_logs : has
  users {
    String id PK
    String email UK
    PlatformRole platformRole
    Boolean shared
    DateTime totpEnabledAt
  }
  sessions {
    String id PK
    String userId FK
    String tokenHash UK
    DateTime expiresAt
  }
  verification_tokens {
    String id PK
    String userId FK
    TokenPurpose purpose
    String tokenHash UK
  }
  merchants {
    String id PK
    String name
    MerchantStatus status
  }
  merchant_members {
    String merchantId FK
    String userId FK
    MemberRole role
  }
  api_keys {
    String id PK
    String merchantId FK
    ApiKeyKind kind
    String keyHash UK
    String[] scopes
  }
  audit_logs {
    String id PK
    String merchantId FK
    String actorId FK
    String action
    DateTime createdAt
  }
```

## Selling and payments

One order can have several failed payments, but only one that is open or successful.

```mermaid
erDiagram
  customers |o--o{ orders : has
  payment_links |o--o{ orders : has
  orders ||--o{ checkout_sessions : has
  orders ||--o{ payments : has
  payments ||--o{ payment_attempts : has
  payments ||--o{ payment_status_changes : has
  payments ||--o{ refunds : has
  payments ||--o{ disputes : has
  payments |o--o{ risk_flags : has
  customers {
    String id PK
    String email
  }
  payment_links {
    String id PK
    String slug UK
    BigInt amount
    Int maxPayments
  }
  orders {
    String id PK
    String customerId FK
    String paymentLinkId FK
    BigInt amount
    String currency
    OrderStatus status
  }
  checkout_sessions {
    String id PK
    String orderId FK
    String tokenHash UK
    CheckoutSessionStatus status
  }
  payments {
    String id PK
    String orderId FK
    PaymentStatus status
    BigInt amount
    BigInt capturedAmount
    BigInt refundedAmount
    BigInt disputedAmount
  }
  payment_attempts {
    String id PK
    String paymentId FK
    Int attemptNumber
    AttemptOutcome outcome
  }
  payment_status_changes {
    String id PK
    String paymentId FK
    PaymentStatus fromStatus
    PaymentStatus toStatus
  }
  refunds {
    String id PK
    String paymentId FK
    BigInt amount
    RefundStatus status
  }
  disputes {
    String id PK
    String paymentId FK
    BigInt amount
    DisputeStatus status
  }
  risk_flags {
    String id PK
    String paymentId FK
    String rule
    RiskFlagStatus status
  }
```

## Ledger and reconciliation

Entries can only be added. Each transaction has equal debits and credits.

```mermaid
erDiagram
  payments ||--o{ refunds : has
  payments |o--o{ ledger_transactions : has
  refunds |o--o{ ledger_transactions : has
  ledger_transactions ||--o{ ledger_entries : has
  ledger_accounts ||--o{ ledger_entries : has
  reconciliation_runs ||--o{ reconciliation_issues : has
  ledger_transactions {
    String id PK
    LedgerTransactionKind kind
    String paymentId FK
    String refundId FK
  }
  ledger_entries {
    String id PK
    String transactionId FK
    String accountId FK
    LedgerDirection direction
    BigInt amount
  }
  ledger_accounts {
    String id PK
    LedgerAccountType type
    String currency
  }
  reconciliation_runs {
    String id PK
    ReconciliationStatus status
  }
  reconciliation_issues {
    String id PK
    String runId FK
    String kind
  }
```

## Webhooks, retries and the sandbox

The sandbox keeps books of its own, as a real payment company would. That is why comparing them means something.

```mermaid
erDiagram
  webhook_events ||--o{ webhook_deliveries : has
  webhook_endpoints ||--o{ webhook_deliveries : has
  sandbox_charges ||--o{ sandbox_refunds : has
  webhook_endpoints {
    String id PK
    String url
    String encryptedSecret
    DateTime failingSince
  }
  webhook_events {
    String id PK
    String type
    Json payload
  }
  webhook_deliveries {
    String id PK
    String eventId FK
    String endpointId FK
    Int attemptNumber
    DeliveryStatus status
  }
  idempotency_records {
    String id PK
    String key
    String requestHash
    String resourceId
  }
  sandbox_charges {
    String paymentId PK
    BigInt amount
    SandboxChargeStatus status
  }
  sandbox_refunds {
    String refundId PK
    String paymentId FK
    BigInt amount
  }
```

## Rules the database enforces itself

An application can have mistakes, so the important rules are also in the database:

- Amounts are whole numbers in the smallest unit and greater than zero.
- An order has at most one payment that is open or successful.
- Refunds, refunds in progress and a dispute together never exceed what was paid.
- A payment's status can only take the steps in [payments.md](payments.md#the-states-of-a-payment).
- An order's price and currency never change.
- Ledger transactions balance. Ledger entries, payment history and the audit log cannot be changed or deleted.
- A capture, a refund and a lost dispute are each written to the ledger once.
- A foreign key between two records of a merchant includes the merchant and the mode, so records of two merchants, or of test and live, can never be linked.

The rules are in `packages/db/prisma/migrations`, and `packages/db/test` tries to break them.

## Transactions and locks

A change and everything that follows from it are saved together: a captured payment, its history, its ledger entries, the paid order and the event for webhooks. Either all of it exists or none of it.

Work on the same payment waits its turn. Locks are always taken in the same sequence, first the order, then the payment link, then the payment, so that two requests never wait for each other.

## How long things are kept

| What                          | How long                       |
| ----------------------------- | ------------------------------ |
| Payments, refunds and ledger  | For ever                       |
| Audit log                     | For ever                       |
| Webhook events and deliveries | 90 days                        |
| Idempotency keys              | 24 hours                       |
| Sessions and email links      | A week after they stop working |
