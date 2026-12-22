-- Background job runs (Inngest functions) and their idempotency claims. Both were in-memory, so the admin jobs monitor showed fixtures
-- and a serverless restart forgot which slots had run.
CREATE TABLE "job_run" (
    "id" BIGSERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ,
    "duration_ms" INTEGER,
    "result" JSONB,
    "error" TEXT,
    CONSTRAINT "job_run_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "job_run_status_check" CHECK ("status" IN ('running', 'ok', 'skipped', 'failed'))
);
CREATE INDEX "job_run_name_started_at_idx" ON "job_run"("name", "started_at" DESC);

CREATE TABLE "job_claim" (
    "key" TEXT NOT NULL,
    "claimed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "job_claim_pkey" PRIMARY KEY ("key")
);
