-- Two-step login, shared demo accounts, and webhooks that switch themselves off.

ALTER TABLE "users"
  ADD COLUMN "settingPasswordHash" TEXT,
  ADD COLUMN "shared" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "encryptedTotpSecret" TEXT,
  ADD COLUMN "totpEnabledAt" TIMESTAMP(3),
  ADD COLUMN "totpLastStep" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "recoveryCodeHashes" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "webhook_endpoints"
  ADD COLUMN "failingSince" TIMESTAMP(3),
  ADD COLUMN "disabledByFailures" BOOLEAN NOT NULL DEFAULT false;

-- Rules Prisma cannot express ------------------------------------------------

ALTER TABLE "users"
  ADD CONSTRAINT "users_totp_needs_secret"
    CHECK ("totpEnabledAt" IS NULL OR "encryptedTotpSecret" IS NOT NULL),
  -- Many people know the password of a shared account, so it never gets more power.
  ADD CONSTRAINT "users_shared_is_not_admin" CHECK (NOT "shared" OR "platformRole" = 'USER');
