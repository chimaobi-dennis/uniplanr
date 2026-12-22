-- Shared fixed-window rate-limit counters, so limits hold across serverless instances.
-- One row per (key, window); the count is bumped atomically with INSERT .. ON CONFLICT. Rows are swept after they expire.
CREATE TABLE "rate_limit_bucket" (
    "key" TEXT NOT NULL,
    "window_start" TIMESTAMPTZ NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "rate_limit_bucket_pkey" PRIMARY KEY ("key","window_start")
);

CREATE INDEX "rate_limit_bucket_expires_at_idx" ON "rate_limit_bucket"("expires_at");

-- Server-side only: no client role may read or write it.
ALTER TABLE "rate_limit_bucket" ENABLE ROW LEVEL SECURITY;
