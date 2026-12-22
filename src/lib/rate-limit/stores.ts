import type { RateLimitResult, RateLimitStore, RawDb } from "./types";

const result = (count: number, limit: number, resetInMs: number): RateLimitResult => ({
  allowed: count <= limit, limit, remaining: Math.max(0, limit - count), retryAfterSec: Math.max(1, Math.ceil(resetInMs / 1000)),
});

/** Per-process. Dev, tests, and the fallback when no shared store is available. */
export function createMemoryStore(now: () => number = Date.now): RateLimitStore {
  const m = new Map<string, { count: number; resetAt: number }>();
  return {
    kind: "memory",
    async consume(key, limit, windowMs) {
      const t = now();
      let e = m.get(key);
      if (!e || e.resetAt <= t) { e = { count: 0, resetAt: t + windowMs }; m.set(key, e); if (m.size > 10_000) for (const [k, v] of m) if (v.resetAt <= t) m.delete(k); }
      e.count++;
      return result(e.count, limit, e.resetAt - t);
    },
    async reset(key) { m.delete(key); },
  };
}

/** Postgres-backed fixed window: one atomic upsert per hit, shared by every instance. Expired rows are swept now and then. */
export function createSqlStore(db: RawDb, now: () => number = Date.now, random: () => number = Math.random): RateLimitStore {
  return {
    kind: "sql",
    async consume(key, limit, windowMs) {
      const t = now();
      const start = Math.floor(t / windowMs) * windowMs;
      const end = start + windowMs;
      const rows = await db.$queryRawUnsafe<{ count: number }[]>(
        `INSERT INTO rate_limit_bucket (key, window_start, count, expires_at) VALUES ($1, $2::timestamptz, 1, $3::timestamptz)
         ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limit_bucket.count + 1 RETURNING count`,
        key, new Date(start).toISOString(), new Date(end).toISOString());
      if (random() < 0.01) void db.$executeRawUnsafe("DELETE FROM rate_limit_bucket WHERE expires_at < now() - interval '1 hour'").catch(() => undefined);
      return result(Number(rows[0]?.count ?? 1), limit, end - t);
    },
    async reset(key) { await db.$executeRawUnsafe("DELETE FROM rate_limit_bucket WHERE key = $1", key); },
  };
}

/** Upstash Redis over its REST API (no connection to hold on serverless): INCR, set the expiry on the first hit, read the TTL. */
export function createUpstashStore(opts: { url: string; token: string; fetch?: typeof fetch }): RateLimitStore {
  const f = opts.fetch ?? fetch;
  const base = opts.url.replace(/\/$/, "");
  const call = async (commands: (string | number)[][]) => {
    const res = await f(`${base}/pipeline`, { method: "POST", headers: { authorization: `Bearer ${opts.token}`, "content-type": "application/json" }, body: JSON.stringify(commands) });
    if (!res.ok) throw new Error(`upstash ${res.status}`);
    return (await res.json()) as { result?: number; error?: string }[];
  };
  return {
    kind: "upstash",
    async consume(key, limit, windowMs) {
      const k = `rl:${key}`;
      const [incr, , ttl] = await call([["INCR", k], ["PEXPIRE", k, windowMs, "NX"], ["PTTL", k]]);
      if (incr?.error || incr?.result === undefined) throw new Error("upstash bad reply");
      const left = Number(ttl?.result ?? windowMs);
      return result(Number(incr.result), limit, left > 0 ? left : windowMs);
    },
    async reset(key) { await call([["DEL", `rl:${key}`]]); },
  };
}
