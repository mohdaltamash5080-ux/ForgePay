-- When each webhook attempt is due, and which are being sent right now.
-- Webhooks were never delivered before this, so the table is still empty.
ALTER TABLE "webhook_deliveries"
  ADD COLUMN "scheduledFor" TIMESTAMP(3) NOT NULL,
  ADD COLUMN "startedAt" TIMESTAMP(3);

CREATE INDEX "webhook_deliveries_status_scheduledFor_idx"
  ON "webhook_deliveries"("status", "scheduledFor");

ALTER TABLE "webhook_deliveries"
  ADD CONSTRAINT "webhook_deliveries_attempt_positive" CHECK ("attemptNumber" > 0),
  ADD CONSTRAINT "webhook_deliveries_finished" CHECK (("status" = 'PENDING') = ("finishedAt" IS NULL));
