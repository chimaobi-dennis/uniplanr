import { CLAIM_LEASE_MS, type RunLog } from "./ports";

interface Sql {
  $queryRawUnsafe<T = unknown>(sql: string, ...v: unknown[]): Promise<T>;
  $executeRawUnsafe(sql: string, ...v: unknown[]): Promise<number>;
}

const lockKey = (key: string) => `${key}#running`;

/**
 * Idempotency claims in the database, shared across instances and restarts. Two kinds of row in job_claim:
 * `<key>` means the work finished (permanent; rows written before this scheme are read the same way), and `<key>#running` is the
 * lease of a run in progress, which another run may take over once it is older than CLAIM_LEASE_MS (the holder died).
 */
export function createSqlRunLog(db: Sql, leaseMs = CLAIM_LEASE_MS): RunLog {
  return {
    async claim(key) {
      const rows = await db.$queryRawUnsafe<{ key: string }[]>(
        `INSERT INTO job_claim (key) SELECT $2 WHERE NOT EXISTS (SELECT 1 FROM job_claim WHERE key = $1)
         ON CONFLICT (key) DO UPDATE SET claimed_at = CURRENT_TIMESTAMP WHERE job_claim.claimed_at < CURRENT_TIMESTAMP - ($3::int * interval '1 millisecond')
         RETURNING key`, key, lockKey(key), leaseMs);
      return rows.length === 1;
    },
    async complete(key) {
      await db.$executeRawUnsafe("INSERT INTO job_claim (key) VALUES ($1) ON CONFLICT (key) DO NOTHING", key);
      await db.$executeRawUnsafe("DELETE FROM job_claim WHERE key = $1", lockKey(key));
    },
    async release(key) {
      await db.$executeRawUnsafe("DELETE FROM job_claim WHERE key = $1", lockKey(key));
    },
  };
}

/** Records one row per run for the admin jobs monitor. A failure to record never changes the job's own outcome. */
export function createJobRecorder(db: Sql, now: () => Date = () => new Date()) {
  return async function record<T extends object>(name: string, run: () => Promise<T>): Promise<T> {
    const started = now();
    let id: string | undefined;
    try { id = String((await db.$queryRawUnsafe<{ id: string }[]>("INSERT INTO job_run (name, status, started_at) VALUES ($1, 'running', $2::timestamptz) RETURNING id::text AS id", name, started.toISOString()))[0]?.id); } catch { /* monitor only */ }
    const finish = async (status: "ok" | "skipped" | "failed", result: unknown, error?: string) => {
      if (!id) return;
      try {
        await db.$executeRawUnsafe("UPDATE job_run SET status = $2, finished_at = $3::timestamptz, duration_ms = $4, result = $5::jsonb, error = $6 WHERE id = $1::bigint",
          id, status, now().toISOString(), Math.max(0, now().getTime() - started.getTime()), JSON.stringify(result ?? null), error ? error.slice(0, 500) : null);
      } catch { /* monitor only */ }
    };
    try {
      const out = await run();
      await finish("skipped" in out && out.skipped ? "skipped" : "ok", out);
      return out;
    } catch (e) {
      await finish("failed", null, e instanceof Error ? `${e.name}: ${e.message}` : "error");
      throw e;
    }
  };
}
