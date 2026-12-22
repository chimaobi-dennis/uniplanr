export interface RateLimitResult { allowed: boolean; limit: number; remaining: number; /** Seconds until the window resets (always at least 1 when blocked). */ retryAfterSec: number }
export interface RateLimitStore {
  /** Count one hit against `key` in the current window and say whether it is allowed. */
  consume(key: string, limit: number, windowMs: number): Promise<RateLimitResult>;
  reset(key: string): Promise<void>;
  readonly kind: "memory" | "sql" | "upstash";
}
export interface RawDb { $queryRawUnsafe<T = unknown>(sql: string, ...values: unknown[]): Promise<T>; $executeRawUnsafe(sql: string, ...values: unknown[]): Promise<number> }
