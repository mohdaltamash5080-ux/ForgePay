-- Suspensions say why, disputes hold money, and risk flags are raised once.
-- The disputes and risk_flags tables were never used before this, so they are empty.

ALTER TABLE "merchants"
  ADD COLUMN "suspendedAt" TIMESTAMP(3),
  ADD COLUMN "suspensionReason" TEXT;

ALTER TABLE "payments" ADD COLUMN "disputedAmount" BIGINT NOT NULL DEFAULT 0;
ALTER TABLE "risk_flags"
  ADD COLUMN "note" TEXT,
  ALTER COLUMN "detail" SET NOT NULL;

DROP INDEX "disputes_paymentId_idx";
CREATE UNIQUE INDEX "disputes_paymentId_key" ON "disputes"("paymentId");
CREATE INDEX "disputes_status_createdAt_idx" ON "disputes"("status", "createdAt");
DROP INDEX "risk_flags_paymentId_idx";
CREATE UNIQUE INDEX "risk_flags_paymentId_rule_key" ON "risk_flags"("paymentId", "rule");
CREATE INDEX "risk_flags_status_createdAt_idx" ON "risk_flags"("status", "createdAt");
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- Rules Prisma cannot express ------------------------------------------------

-- Refunds and a dispute together can never take more than was paid.
ALTER TABLE "payments"
  DROP CONSTRAINT "payments_refunds_within_capture",
  ADD CONSTRAINT "payments_returns_within_capture" CHECK (
    "disputedAmount" >= 0
    AND "refundedAmount" + "refundPendingAmount" + "disputedAmount" <= "capturedAmount"
  );

ALTER TABLE "disputes"
  ADD CONSTRAINT "disputes_resolved" CHECK (("status" = 'OPEN') = ("resolvedAt" IS NULL));
ALTER TABLE "risk_flags"
  ADD CONSTRAINT "risk_flags_resolved" CHECK (("status" = 'OPEN') = ("resolvedAt" IS NULL));

-- A lost dispute is written to the ledger only once.
CREATE UNIQUE INDEX "ledger_one_reversal_per_payment" ON "ledger_transactions" ("paymentId")
  WHERE "kind" = 'REVERSAL';

-- A decision on a dispute is final.
CREATE FUNCTION forgepay_dispute_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" <> 'OPEN' OR NEW."amount" <> OLD."amount" OR NEW."paymentId" <> OLD."paymentId" THEN
    RAISE EXCEPTION 'Dispute % cannot be changed like this', OLD."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "disputes_rules" BEFORE UPDATE ON "disputes"
  FOR EACH ROW EXECUTE FUNCTION forgepay_dispute_rules();
