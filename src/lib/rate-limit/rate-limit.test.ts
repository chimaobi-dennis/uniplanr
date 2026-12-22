// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
// eslint-disable-next-line no-restricted-imports -- the accounts limiter adapter has no public export; it is the thing under test here
import { sharedLimiter } from "@/modules/accounts/rate-limit";
import { withSearchPath } from "@/server/db";
import { createMemoryStore, createRateLimiter, createSqlStore, createUpstashStore, enforce, rateLimitedError, retryAfterOf, setRateLimitDb, tooManyRequests, type RawDb } from "./index";

describe("memory store", () => {
  it("allows up to the limit, then blocks with a Retry-After, and a new window starts clean", async () => {
    let t = 1_000_000; const s = createMemoryStore(() => t);
    const r = [await s.consume("k", 2, 60_000), await s.consume("k", 2, 60_000), await s.consume("k", 2, 60_000)];
    expect(r.map((x) => x.allowed)).toEqual([true, true, false]);
    expect(r[2]!.retryAfterSec).toBe(60);
    t += 61_000;
    expect((await s.consume("k", 2, 60_000)).allowed).toBe(true);
    await s.reset("k"); await s.consume("k", 1, 60_000); await s.reset("k");
    expect((await s.consume("k", 1, 60_000)).allowed).toBe(true);
  });
  it("keys do not share a budget", async () => {
    const s = createMemoryStore();
    await s.consume("a", 1, 1000);
    expect((await s.consume("b", 1, 1000)).allowed).toBe(true);
  });
});

describe("Upstash store (REST)", () => {
  it("sends INCR, PEXPIRE NX and PTTL in one pipeline and reads the answer", async () => {
    const calls: { url: string; body: unknown[][]; auth: string | null }[] = [];
    let n = 0;
    const fetchFake = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get("authorization") });
      n++; return Response.json([{ result: n }, { result: n === 1 ? 1 : 0 }, { result: 42_000 }]);
    }) as unknown as typeof fetch;
    const s = createUpstashStore({ url: "https://x.upstash.io/", token: "tok", fetch: fetchFake });
    expect((await s.consume("login:a", 1, 60_000)).allowed).toBe(true);
    const blocked = await s.consume("login:a", 1, 60_000);
    expect(blocked).toMatchObject({ allowed: false, retryAfterSec: 42 });
    expect(calls[0]).toMatchObject({ url: "https://x.upstash.io/pipeline", auth: "Bearer tok" });
    expect(calls[0]!.body[0]).toEqual(["INCR", "rl:login:a"]);
    expect(calls[0]!.body[1]).toEqual(["PEXPIRE", "rl:login:a", 60000, "NX"]);
  });
});

describe("createRateLimiter", () => {
  it("prefers Upstash when configured, else the database, else memory", async () => {
    const memory = createRateLimiter({ env: {} });
    await memory.consume("a", 5, 1000); expect(memory.kind).toBe("memory");
    const up = createRateLimiter({ env: { UPSTASH_REDIS_REST_URL: "https://u", UPSTASH_REDIS_REST_TOKEN: "t" }, fetch: (async () => Response.json([{ result: 1 }, { result: 1 }, { result: 1000 }])) as unknown as typeof fetch });
    expect(up.kind).toBe("upstash");
  });
  it("fails open (and does not throw) when the shared store is down", async () => {
    const l = createRateLimiter({ env: { UPSTASH_REDIS_REST_URL: "https://u", UPSTASH_REDIS_REST_TOKEN: "t" }, fetch: (async () => { throw new Error("network"); }) as unknown as typeof fetch });
    expect((await l.consume("k", 1, 1000)).allowed).toBe(true);
  });
});

describe("helpers", () => {
  it("rateLimitedError carries Retry-After and a friendly wait; tooManyRequests is a real 429", async () => {
    const e = rateLimitedError({ allowed: false, limit: 5, remaining: 0, retryAfterSec: 600 });
    expect(e.code).toBe("rate_limited"); expect(e.message).toMatch(/10 minutes/); expect(retryAfterOf(e)).toBe(600);
    expect(retryAfterOf(new Error("x"))).toBeUndefined();
    const res = tooManyRequests({ retryAfterSec: 30 });
    expect(res.status).toBe(429); expect(res.headers.get("retry-after")).toBe("30");
    expect(await res.json()).toMatchObject({ error: "rate_limited", retryAfterSec: 30 });
  });
  it("enforce throws on the 21st chat message in a minute and not before; the accounts limiter shares the same store", async () => {
    setRateLimitDb(async () => null);
    for (let i = 0; i < 20; i++) await enforce("chat", "user-enforce");
    await expect(enforce("chat", "user-enforce")).rejects.toMatchObject({ code: "rate_limited" });
    await enforce("chat", "someone-else");
    const acct = sharedLimiter();
    for (let i = 0; i < 5; i++) await acct.hit("passwordReset:me@example.test", 5, 3_600_000);
    await expect(acct.hit("passwordReset:me@example.test", 5, 3_600_000)).rejects.toMatchObject({ code: "rate_limited", details: { retryAfterSec: expect.any(Number) } });
    await acct.reset("passwordReset:me@example.test");
    await acct.hit("passwordReset:me@example.test", 5, 3_600_000);
  });
});

describe("SQL store on a real database (PGlite with the migrations)", () => {
  let pg: Awaited<ReturnType<typeof startTestDb>>; let db: RawDb;
  beforeAll(async () => { pg = await startTestDb(); await pg.pg.exec("SET search_path = public"); db = withSearchPath(pg.client as never, "uniplanr") as never as RawDb; }, 120_000);
  afterAll(async () => { await pg?.stop(); });

  it("counts atomically: 12 simultaneous hits against a limit of 5 let exactly 5 through", async () => {
    const s = createSqlStore(db);
    const results = await Promise.all(Array.from({ length: 12 }, () => s.consume("burst", 5, 60_000)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    expect(results.filter((r) => !r.allowed).every((r) => r.retryAfterSec >= 1 && r.retryAfterSec <= 60)).toBe(true);
  });
  it("two store instances (two serverless instances) share one budget; reset clears it; windows roll", async () => {
    let t = Date.UTC(2026, 11, 22, 10, 0, 0);
    const a = createSqlStore(db, () => t), b = createSqlStore(db, () => t);
    await a.consume("shared", 2, 60_000); await b.consume("shared", 2, 60_000);
    expect((await a.consume("shared", 2, 60_000)).allowed).toBe(false);
    t += 60_000;
    expect((await b.consume("shared", 2, 60_000)).allowed).toBe(true);
    await a.reset("shared");
    expect((await b.consume("shared", 1, 60_000)).allowed).toBe(true);
  });
  it("through createRateLimiter with a database it is the SQL store, and old rows are swept", async () => {
    const l = createRateLimiter({ env: {}, db: async () => db });
    await l.consume("viaLimiter", 1, 1000);
    expect(l.kind).toBe("sql");
    await db.$executeRawUnsafe("INSERT INTO rate_limit_bucket (key, window_start, count, expires_at) VALUES ('old', now() - interval '3 hours', 1, now() - interval '2 hours')");
    const sweeper = createSqlStore(db, Date.now, () => 0); // random() < 0.01: sweep on this call
    await sweeper.consume("sweep", 5, 1000);
    await new Promise((r) => setTimeout(r, 150));
    expect(Number((await db.$queryRawUnsafe<{ n: string }[]>("SELECT count(*)::text AS n FROM rate_limit_bucket WHERE key = 'old'"))[0]!.n)).toBe(0);
  });
});
