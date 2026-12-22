-- CreateEnum
CREATE TYPE "SandboxChargeStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- DropIndex
DROP INDEX "payment_status_changes_paymentId_createdAt_idx";

-- AlterTable
ALTER TABLE "idempotency_records" ADD COLUMN     "lockedUntil" TIMESTAMP(3) NOT NULL,
ADD COLUMN     "resourceId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "payment_status_changes" ADD COLUMN     "sequence" SERIAL NOT NULL;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "instrument" TEXT NOT NULL,
ADD COLUMN     "providerReference" TEXT;

-- CreateTable
CREATE TABLE "sandbox_charges" (
    "paymentId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "instrument" TEXT,
    "amount" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "status" "SandboxChargeStatus" NOT NULL,
    "settlesAt" TIMESTAMP(3),
    "failureCode" TEXT,
    "refundedAmount" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sandbox_charges_pkey" PRIMARY KEY ("paymentId")
);

-- CreateTable
CREATE TABLE "sandbox_refunds" (
    "refundId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "succeeded" BOOLEAN NOT NULL,
    "failureCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sandbox_refunds_pkey" PRIMARY KEY ("refundId")
);

-- CreateIndex
CREATE UNIQUE INDEX "sandbox_charges_reference_key" ON "sandbox_charges"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "sandbox_refunds_reference_key" ON "sandbox_refunds"("reference");

-- CreateIndex
CREATE INDEX "sandbox_refunds_paymentId_idx" ON "sandbox_refunds"("paymentId");

-- CreateIndex
CREATE INDEX "payment_status_changes_paymentId_sequence_idx" ON "payment_status_changes"("paymentId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_providerReference_key" ON "payments"("provider", "providerReference");

-- AddForeignKey
ALTER TABLE "sandbox_refunds" ADD CONSTRAINT "sandbox_refunds_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "sandbox_charges"("paymentId") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Rules Prisma cannot express ------------------------------------------------

ALTER TABLE "sandbox_charges"
  ADD CONSTRAINT "sandbox_charges_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "sandbox_charges_refunds_within_amount"
    CHECK ("refundedAmount" >= 0 AND "refundedAmount" <= "amount");
ALTER TABLE "sandbox_refunds"
  ADD CONSTRAINT "sandbox_refunds_amount_positive" CHECK ("amount" > 0);

-- Money for one capture, or one refund, is written to the ledger only once.
CREATE UNIQUE INDEX "ledger_one_capture_per_payment" ON "ledger_transactions" ("paymentId")
  WHERE "kind" = 'CAPTURE';
CREATE UNIQUE INDEX "ledger_one_entry_per_refund" ON "ledger_transactions" ("refundId")
  WHERE "kind" = 'REFUND';

-- An order's price is fixed once it exists.
CREATE FUNCTION forgepay_order_price_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."amount" <> OLD."amount" OR NEW."currency" <> OLD."currency" THEN
    RAISE EXCEPTION 'The amount and currency of order % cannot change', OLD."id";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "orders_price_fixed" BEFORE UPDATE ON "orders"
  FOR EACH ROW EXECUTE FUNCTION forgepay_order_price_fixed();

-- Payments follow the same state diagram as packages/core/src/payment-states.ts.
-- A test compares the two, so they cannot drift apart.
CREATE FUNCTION forgepay_payment_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."amount" <> OLD."amount" OR NEW."currency" <> OLD."currency" OR NEW."orderId" <> OLD."orderId" THEN
    RAISE EXCEPTION 'The amount, currency and order of payment % cannot change', OLD."id";
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
    CASE OLD."status"
      WHEN 'PENDING' THEN NEW."status" IN ('AUTHORISED', 'FAILED', 'EXPIRED', 'CANCELLED')
      WHEN 'AUTHORISED' THEN NEW."status" IN ('CAPTURED', 'EXPIRED', 'CANCELLED')
      WHEN 'CAPTURED' THEN NEW."status" IN ('PARTIALLY_REFUNDED', 'REFUNDED')
      WHEN 'PARTIALLY_REFUNDED' THEN NEW."status" = 'REFUNDED'
      ELSE false
    END
  ) THEN
    RAISE EXCEPTION 'Payment % cannot go from % to %', OLD."id", OLD."status", NEW."status";
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "payments_rules" BEFORE UPDATE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION forgepay_payment_rules();

-- Phase 2 allowed one successful payment per order. This is stricter: a second
-- payment cannot even start while one is open, so the provider is never asked
-- to charge the customer twice.
DROP INDEX "payments_one_success_per_order";
CREATE UNIQUE INDEX "payments_one_live_per_order" ON "payments" ("orderId")
  WHERE "status" IN ('PENDING', 'AUTHORISED', 'CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED');
