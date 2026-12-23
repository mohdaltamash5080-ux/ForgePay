-- A demo business that anyone may open, and the two things in it that the demo
-- store needs and visitors must not break.

ALTER TABLE "merchants" ADD COLUMN "shared" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "api_keys" ADD COLUMN "protected" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "webhook_endpoints" ADD COLUMN "protected" BOOLEAN NOT NULL DEFAULT false;
