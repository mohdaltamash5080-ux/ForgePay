-- Rules the database enforces itself, so an application bug cannot break them.

-- 1. Valid values ----------------------------------------------------------

ALTER TABLE "users"
  ADD CONSTRAINT "users_email_lowercase" CHECK ("email" = lower("email"));

ALTER TABLE "merchants"
  ADD CONSTRAINT "merchants_currency_format" CHECK ("defaultCurrency" ~ '^[A-Z]{3}$');

ALTER TABLE "payment_links"
  ADD CONSTRAINT "payment_links_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "payment_links_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "payment_links_max_payments_positive" CHECK ("maxPayments" IS NULL OR "maxPayments" > 0);

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "orders_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$');

ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "refunds_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$');

ALTER TABLE "disputes"
  ADD CONSTRAINT "disputes_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "ledger_entries"
  ADD CONSTRAINT "ledger_entries_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "ledger_entries_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$');

-- 2. A payment's money totals always make sense -----------------------------

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "payments_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT "payments_capture_all_or_nothing" CHECK ("capturedAmount" IN (0, "amount")),
  ADD CONSTRAINT "payments_refund_totals_not_negative" CHECK ("refundedAmount" >= 0 AND "refundPendingAmount" >= 0),
  ADD CONSTRAINT "payments_refunds_within_capture" CHECK ("refundedAmount" + "refundPendingAmount" <= "capturedAmount"),
  ADD CONSTRAINT "payments_status_matches_totals" CHECK (
    CASE "status"
      WHEN 'CAPTURED' THEN "capturedAmount" = "amount" AND "refundedAmount" = 0
      WHEN 'PARTIALLY_REFUNDED' THEN "refundedAmount" > 0 AND "refundedAmount" < "capturedAmount"
      WHEN 'REFUNDED' THEN "capturedAmount" = "amount" AND "refundedAmount" = "capturedAmount"
      ELSE "capturedAmount" = 0
    END
  );

-- 3. Only one successful payment per order ----------------------------------

CREATE UNIQUE INDEX "payments_one_success_per_order" ON "payments" ("orderId")
  WHERE "status" IN ('AUTHORISED', 'CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED');

-- 4. History cannot be edited or deleted ------------------------------------

CREATE FUNCTION forgepay_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE TRIGGER "ledger_entries_append_only" BEFORE UPDATE OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION forgepay_reject_change();
CREATE TRIGGER "ledger_entries_no_truncate" BEFORE TRUNCATE ON "ledger_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION forgepay_reject_change();

CREATE TRIGGER "ledger_transactions_append_only" BEFORE UPDATE OR DELETE ON "ledger_transactions"
  FOR EACH ROW EXECUTE FUNCTION forgepay_reject_change();
CREATE TRIGGER "ledger_transactions_no_truncate" BEFORE TRUNCATE ON "ledger_transactions"
  FOR EACH STATEMENT EXECUTE FUNCTION forgepay_reject_change();

CREATE TRIGGER "payment_status_changes_append_only" BEFORE UPDATE OR DELETE ON "payment_status_changes"
  FOR EACH ROW EXECUTE FUNCTION forgepay_reject_change();
CREATE TRIGGER "payment_status_changes_no_truncate" BEFORE TRUNCATE ON "payment_status_changes"
  FOR EACH STATEMENT EXECUTE FUNCTION forgepay_reject_change();

CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION forgepay_reject_change();
CREATE TRIGGER "audit_logs_no_truncate" BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION forgepay_reject_change();

-- 5. Every ledger transaction balances --------------------------------------
-- "Deferred" means the check runs at commit, after all entries are written.

CREATE FUNCTION forgepay_check_ledger_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  transaction_id text;
  debits numeric;
  credits numeric;
  currencies integer;
BEGIN
  IF TG_TABLE_NAME = 'ledger_transactions' THEN
    transaction_id := NEW."id";
  ELSE
    transaction_id := NEW."transactionId";
  END IF;

  SELECT
    coalesce(sum("amount") FILTER (WHERE "direction" = 'DEBIT'), 0),
    coalesce(sum("amount") FILTER (WHERE "direction" = 'CREDIT'), 0),
    count(DISTINCT "currency")
  INTO debits, credits, currencies
  FROM "ledger_entries"
  WHERE "transactionId" = transaction_id;

  IF debits = 0 OR debits <> credits OR currencies <> 1 THEN
    RAISE EXCEPTION 'Ledger transaction % does not balance: debits %, credits %, currencies %',
      transaction_id, debits, credits, currencies
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ledger_transactions_balance" AFTER INSERT ON "ledger_transactions"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION forgepay_check_ledger_balance();
CREATE CONSTRAINT TRIGGER "ledger_entries_balance" AFTER INSERT ON "ledger_entries"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION forgepay_check_ledger_balance();
