import type { RunLog } from "./ports";

interface Sql {
  $queryRawUnsafe<T = unknown>(sql: string, ...v: unknown[]): Promise<T>;
  $executeRawUnsafe(sql: string, ...v: unknown[]): Promise<number>;
}

/** Idempotency claims in the database: the first writer of a key wins across instances and restarts. */
export function createSqlRunLog(db: Sql): RunLog {
  return {
    async claim(key) {
      const rows = await db.$queryRawUnsafe<{ key: string }[]>("INSERT INTO job_claim (key) VALUES ($1) ON CONFLICT (key) DO NOTHING RETURNING key", key);
      return rows.length === 1;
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
