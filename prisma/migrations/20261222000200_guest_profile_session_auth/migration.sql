-- AlterTable
ALTER TABLE "session" ADD COLUMN     "authenticated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "guest_session" ADD COLUMN     "profile" JSONB,
ADD COLUMN     "profile_version" INTEGER NOT NULL DEFAULT 0;

