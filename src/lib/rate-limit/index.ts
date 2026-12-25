import { AppError } from "@/contracts";
import { logger } from "@/lib/log/logger";
import { createMemoryStore, createSqlStore, createUpstashStore } from "./stores";
import type { RateLimitResult, RateLimitStore, RawDb } from "./types";

export * from "./types";
export { createMemoryStore, createSqlStore, createUpstashStore } from "./stores";

/** Named limits. The accounts module keeps its own table (login, register, password reset, phone code, 2FA) and uses the same store. */
export const POLICIES = {
  chat: { limit: 20, windowMs: 60_000 },
  // Guests have no account budget, so their AI cost is bounded here: per network address, per guest session, and across all guests.
  chatGuestIp: { limit: 60, windowMs: 60 * 60_000 },
  chatGuestDay: { limit: 40, windowMs: 24 * 60 * 60_000 },
  chatGuestGlobal: { limit: 3000, windowMs: 24 * 60 * 60_000 },
  documentGeneration: { limit: 30, windowMs: 60 * 60_000 },
  ingestionTrigger: { limit: 10, windowMs: 60 * 60_000 },
  webhook: { limit: 300, windowMs: 60_000 },
} as const;
export type PolicyName = keyof typeof POLICIES;

export interface Env { UPSTASH_REDIS_REST_URL?: string; UPSTASH_REDIS_REST_TOKEN?: string }

/**
 * Which store: Upstash when both its variables are set, else the database when one is wired, else this process's memory.
 * The database is resolved on each call (the container wires it after this module loads). If the shared store errors, the request is
 * allowed and the error is logged: a limiter outage must not take sign-in or checkout down with it.
 */
export function createRateLimiter(opts: { env?: Env; db?: () => Promise<RawDb | null>; fetch?: typeof fetch; now?: () => number } = {}): RateLimitStore {
  const env = opts.env ?? process.env;
  const memory = createMemoryStore(opts.now);
  const upstash = env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN ? createUpstashStore({ url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN, fetch: opts.fetch }) : null;
  let sql: { db: RawDb; store: RateLimitStore } | null = null;
  const pick = async (): Promise<RateLimitStore> => {
    if (upstash) return upstash;
    const db = opts.db ? await opts.db() : null;
    if (!db) return memory;
    if (!sql || sql.db !== db) sql = { db, store: createSqlStore(db, opts.now) };
    return sql.store;
  };
  return {
    get kind() { return upstash ? "upstash" : sql ? "sql" : "memory"; },
    async consume(key, limit, windowMs) {
      try { return await (await pick()).consume(key, limit, windowMs); }
      catch (err) { logger.error("ratelimit.store_failed", { err }); return { allowed: true, limit, remaining: limit, retryAfterSec: 1 }; }
    },
    async reset(key) { try { await (await pick()).reset(key); } catch (err) { logger.error("ratelimit.reset_failed", { err }); } },
  };
}

// ── process-wide instance, wired to the database by the composition root ──
const KEY = Symbol.for("uniplanr.rateLimit");
type Holder = { db: () => Promise<RawDb | null>; limiter?: RateLimitStore };
const holder = (): Holder => ((globalThis as Record<symbol, unknown>)[KEY] ??= { db: async () => null } as Holder) as Holder;
export function setRateLimitDb(db: () => Promise<RawDb | null>): void { const h = holder(); h.db = db; h.limiter = undefined; }
export const rateLimiter = (): RateLimitStore => { const h = holder(); return (h.limiter ??= createRateLimiter({ db: () => h.db() })); };

/** The error a blocked caller gets: code `rate_limited`, with how long to wait in `details.retryAfterSec`. */
export function rateLimitedError(r: RateLimitResult, message = "Too many requests. Please wait a little and try again."): AppError {
  const mins = Math.ceil(r.retryAfterSec / 60);
  return new AppError("rate_limited", r.retryAfterSec >= 90 ? `${message} Try again in about ${mins} minute${mins === 1 ? "" : "s"}.` : message, { retryable: true, details: { retryAfterSec: r.retryAfterSec, retryAfterMs: r.retryAfterSec * 1000 } });
}

/** Count one hit for a named policy and throw `rate_limited` when it is over. */
export async function enforce(policy: PolicyName, key: string, message?: string): Promise<void> {
  const p = POLICIES[policy];
  const r = await rateLimiter().consume(`${policy}:${key}`, p.limit, p.windowMs);
  if (!r.allowed) throw rateLimitedError(r, message);
}

/** HTTP form: 429 with Retry-After, for route handlers. */
export function tooManyRequests(r: Pick<RateLimitResult, "retryAfterSec">, body: Record<string, unknown> = { ok: false, error: "rate_limited" }): Response {
  return Response.json({ ...body, retryAfterSec: r.retryAfterSec }, { status: 429, headers: { "Retry-After": String(r.retryAfterSec), "Cache-Control": "no-store" } });
}

/** Retry-After seconds from an error thrown by `enforce` / the accounts limiter, if it is one. */
export function retryAfterOf(e: unknown): number | undefined {
  const d = (e as { details?: { retryAfterSec?: unknown } } | null)?.details?.retryAfterSec;
  return typeof d === "number" && (e as { code?: string }).code === "rate_limited" ? d : undefined;
}
