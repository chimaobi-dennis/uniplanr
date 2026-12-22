-- AlterTable
ALTER TABLE "audit_log" ADD COLUMN     "actor_ref" TEXT,
ADD COLUMN     "hash" TEXT,
ADD COLUMN     "ip" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'write',
ADD COLUMN     "prev_hash" TEXT;

-- CreateIndex
CREATE INDEX "audit_log_kind_created_at_idx" ON "audit_log"("kind", "created_at");

