import { AppError } from "@/contracts";
import { rateLimiter, rateLimitedError } from "@/lib/rate-limit";

export interface RateLimiter {
  /** Throws AppError("rate_limited") when over the limit; otherwise records a hit. */
  hit(key: string, limit: number, windowMs: number): Promise<void>;
  reset(key: string): Promise<void>;
}

/** Sliding-window in-memory limiter. The production adapter (Redis/Postgres) implements the same interface. */
export function createMemoryRateLimiter(clock: () => number = Date.now): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    async hit(key, limit, windowMs) {
      const t = clock();
      const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        throw new AppError("rate_limited", "Too many attempts, try again later", { retryable: true, details: { retryAfterMs: windowMs - (t - recent[0]!) } });
      }
      recent.push(t); hits.set(key, recent);
    },
    async reset(key) { hits.delete(key); },
  };
}

export const LIMITS = {
  login: { limit: 8, windowMs: 15 * 60_000 },
  register: { limit: 5, windowMs: 60 * 60_000 },
  passwordReset: { limit: 5, windowMs: 60 * 60_000 },
  phoneCode: { limit: 5, windowMs: 60 * 60_000 },
  twoFactor: { limit: 6, windowMs: 15 * 60_000 },
} as const;

/**
 * The production limiter: counters live in the shared store (Upstash or the database, memory when neither is wired), so a limit holds
 * across serverless instances. The service already bumps the same key it checks, so `hit` = consume + throw when blocked.
 */
export function sharedLimiter(): RateLimiter {
  return {
    async hit(key, limit, windowMs) {
      const r = await rateLimiter().consume(`acct:${key}`, limit, windowMs);
      if (!r.allowed) throw rateLimitedError(r, "Too many attempts, try again later");
    },
    async reset(key) { await rateLimiter().reset(`acct:${key}`); },
  };
}
