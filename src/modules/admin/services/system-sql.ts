/**
 * Feature flags, site settings and the jobs monitor on the real database. Flags and site settings live in the `setting` table
 * (`system.flags`, `system.site`), which `_shared/system-settings` reads for whoever enforces them; jobs come from `job_run`.
 */
import { AppError } from "@/contracts";
import { FLAG_DEFS, FLAGS_KEY, SITE_DEFAULTS, SITE_KEY, invalidateSystemSettings, type FlagState } from "../../_shared/system-settings";
import type { AdminContext } from "../guard";
import type { SqlTx } from "../sql-audit";
import type * as T from "../types";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : "");
/** The Inngest functions the console may re-run (ids from src/inngest/functions.ts). */
export const KNOWN_JOBS = ["deadline-scan", "roll-forward", "ingestion-refresh", "document-purge", "link-health", "budget-rollup", "scholarship-expiry", "payment-reconcile"] as const;

export function createSqlSystemOverrides(db: SqlTx) {
  const q = <X = Record<string, unknown>>(sql: string, ...v: unknown[]) => db.$queryRawUnsafe<X[]>(sql, ...v);
  const read = async <V>(key: string, fallback: V): Promise<V> => { const r = (await q<{ value: V }>("SELECT value FROM setting WHERE key = $1", key))[0]; return r ? r.value : fallback; };
  const write = async (ctx: AdminContext, key: string, value: unknown) => {
    await db.$executeRawUnsafe(`INSERT INTO setting (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3::uuid, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      key, JSON.stringify(value), UUID.test(ctx.actor.userId) ? ctx.actor.userId : null);
    invalidateSystemSettings();
  };
  return {
    source: "real" as const,
    async flags(): Promise<T.FeatureFlag[]> {
      const saved = await read<Record<string, FlagState>>(FLAGS_KEY, {});
      return FLAG_DEFS.map((d) => { const s = saved[d.key]; return { key: d.key, description: d.description, enabled: s ? s.enabled : d.defaultEnabled, rolloutPct: s?.rolloutPct ?? 100, updatedAt: s?.updatedAt ?? "", updatedBy: s?.updatedBy ?? "" }; });
    },
    async setFlag(ctx: AdminContext, input: { key: string; enabled: boolean; rolloutPct: number }) {
      const def = FLAG_DEFS.find((f) => f.key === input.key);
      if (!def) throw new AppError("not_found", "Flag not found");
      if (!Number.isInteger(input.rolloutPct) || input.rolloutPct < 0 || input.rolloutPct > 100) throw new AppError("validation_failed", "Rollout is 0-100", { details: { field: "rolloutPct" } });
      const saved = await read<Record<string, FlagState>>(FLAGS_KEY, {});
      const before = saved[def.key] ?? { enabled: def.defaultEnabled, rolloutPct: 100 };
      saved[def.key] = { enabled: input.enabled, rolloutPct: input.rolloutPct, updatedAt: ctx.at, updatedBy: ctx.actor.userId };
      await write(ctx, FLAGS_KEY, saved);
      await ctx.write("system.flag.set", { type: "feature_flag", id: def.key }, { before: { enabled: before.enabled, rolloutPct: before.rolloutPct }, after: { enabled: input.enabled, rolloutPct: input.rolloutPct } });
    },
    async site(): Promise<T.SiteSettings> { return { ...SITE_DEFAULTS, ...(await read<Partial<T.SiteSettings>>(SITE_KEY, {})) }; },
    async saveSite(ctx: AdminContext, patch: Partial<T.SiteSettings>) {
      const before = await this.site();
      const after = { ...before, ...patch };
      await write(ctx, SITE_KEY, after);
      await ctx.write("system.settings.save", { type: "settings", id: "site" }, { before, after });
    },
    async jobs(): Promise<T.JobRow[]> {
      const rows = await q(`SELECT DISTINCT ON (name) id::text, name, status, started_at, duration_ms, error,
        (SELECT count(*) FROM job_run r2 WHERE r2.name = r.name AND r2.status = 'failed' AND r2.started_at > now() - interval '24 hours')::int AS failures
        FROM job_run r ORDER BY name, started_at DESC`);
      const seen = new Map(rows.map((r) => [String(r.name), r]));
      return KNOWN_JOBS.map((name) => {
        const r = seen.get(name);
        return r ? { id: name, name, status: r.status === "skipped" ? "ok" as const : r.status as T.JobRow["status"], lastRunAt: iso(r.started_at), durationMs: Number(r.duration_ms ?? 0), retries: Number(r.failures ?? 0), ...(r.error ? { error: String(r.error) } : {}) }
          : { id: name, name, status: "queued" as const, lastRunAt: "", durationMs: 0, retries: 0 };
      });
    },
    /** Re-runs a known job by sending its Inngest event. `trigger` is supplied by the caller that owns the Inngest client. */
    async retryJob(ctx: AdminContext, id: string, trigger?: (name: string) => Promise<void>) {
      if (!(KNOWN_JOBS as readonly string[]).includes(id)) throw new AppError("not_found", "Job not found");
      if (!trigger) throw new AppError("conflict", "Background jobs are not configured on this deployment, so the job was not started");
      await trigger(id);
      await ctx.write("system.job.retry", { type: "job", id });
    },
  };
}
