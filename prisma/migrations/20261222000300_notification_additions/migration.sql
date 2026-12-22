-- AlterEnum
ALTER TYPE "notification_priority" ADD VALUE 'urgent';

-- AlterEnum
ALTER TYPE "reminder_status" ADD VALUE 'skipped';

-- AlterTable
ALTER TABLE "notification" ADD COLUMN     "dedupe_key" TEXT;

-- AlterTable
ALTER TABLE "notification_delivery" ADD COLUMN     "body" TEXT,
ADD COLUMN     "next_attempt_at" TIMESTAMPTZ,
ADD COLUMN     "notification_key" TEXT,
ADD COLUMN     "recipient" TEXT,
ADD COLUMN     "subject" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "notification_user_id_dedupe_key_key" ON "notification"("user_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "notification_delivery_status_next_attempt_at_idx" ON "notification_delivery"("status", "next_attempt_at");

