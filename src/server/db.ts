import type { EnvRecord } from "./config";

/** The Postgres schema that holds schema v2 (docs/supabase.md). `public` is empty and never touched. */
export const DB_SCHEMA = "uniplanr";

export type DbPing = { reachable: boolean; schemaPresent: boolean; latencyMs: number; error?: string };

/**
 * Database handle. `client` is the Prisma client (typed `unknown` here on purpose: modules receive it through
 * `ModuleDeps.db` and cast to the generated type; the composition root does not depend on model names).
 * `mode: "memory"` means DATABASE_URL is unset: modules fall back to their in-memory repositories.
 */
export interface Db {
  readonly mode: "prisma" | "memory";
  readonly schema: string;
  /** Lazily creates the Prisma client; null in memory mode. */
  client(): Promise<unknown | null>;
  ping(): Promise<DbPing>;
  close(): Promise<void>;
}

type RawCapable = { $transaction(ops: unknown[] | ((tx: RawCapable) => Promise<unknown>), opts?: unknown): Promise<unknown>; $executeRawUnsafe(sql: string, ...v: unknown[]): unknown } & Record<string, unknown>;
const RAW_METHODS = new Set(["$queryRaw", "$executeRaw", "$queryRawUnsafe", "$executeRawUnsafe"]);

/**
 * The driver adapter qualifies typed Prisma queries with the schema, but raw SQL with unqualified table names runs against the
 * connection's search_path (`public`), and a transaction-mode pooler (Supabase :6543) ignores role/startup settings.
 * Every raw call therefore runs as one batched transaction that starts with `SET LOCAL search_path` (transaction-scoped, pooler-safe).
 */
export function withSearchPath<T extends RawCapable>(client: T, schema: string): T {
  const set = `SET LOCAL search_path TO "${schema.replace(/"/g, "")}", public`;
  return new Proxy(client, {
    get(target, prop, receiver) {
      const orig = Reflect.get(target, prop, target) as unknown;
      if (typeof prop === "string" && RAW_METHODS.has(prop) && typeof orig === "function") {
        return async (...args: unknown[]) => {
          const raw = orig as (...a: unknown[]) => unknown;
          const out = (await target.$transaction([target.$executeRawUnsafe(set), raw.apply(target, args)])) as unknown[];
          return out[1];
        };
      }
      if (prop === "$transaction" && typeof orig === "function") {
        // Interactive (`$transaction(async (tx) => ...)`) and batched transactions run raw SQL on the connection's search_path too: set it first.
        return (arg: unknown, ...rest: unknown[]) => {
          const run = orig as (...a: unknown[]) => Promise<unknown>;
          if (typeof arg === "function") return run.call(target, async (tx: RawCapable) => { await tx.$executeRawUnsafe(set); return (arg as (t: RawCapable) => Promise<unknown>)(tx); }, ...rest);
          if (Array.isArray(arg)) return run.call(target, [target.$executeRawUnsafe(set), ...arg], ...rest).then((out) => (out as unknown[]).slice(1));
          return run.call(target, arg, ...rest);
        };
      }
      return typeof orig === "function" ? (orig as (...a: unknown[]) => unknown).bind(target) : Reflect.get(target, prop, receiver);
    },
  });
}

export interface DbFactories {
  /** `new PrismaClient({ adapter: new PrismaPg({ connectionString, ...(poolMax ? { max: poolMax } : {}) }, { schema }) })` */
  createPrisma(connectionString: string, schema: string, poolMax?: number): Promise<{ $disconnect(): Promise<void> }>;
  /** One cheap query on the SHARED client (no new pool per call); must enforce its own timeout. */
  probe(client: unknown, schema: string, timeoutMs: number): Promise<{ schemaPresent: boolean }>;
}

export const defaultDbFactories: DbFactories = {
  async createPrisma(connectionString, schema, poolMax) {
    const [{ PrismaPg }, { PrismaClient }] = await Promise.all([import("@prisma/adapter-pg"), import("@/generated/prisma/client")]);
    // The schema goes to the adapter, not the URL: `pg` ignores ?schema= (docs/supabase.md).
    const counting = process.env.UNIPLANR_QUERY_LOG === "1"; // measurement only (scripts/measure-queries.ts): one log line per statement
    const client = new PrismaClient({ adapter: new PrismaPg({ connectionString, ...(poolMax ? { max: poolMax } : {}) }, { schema }), ...(counting ? { log: [{ emit: "event", level: "query" }] } : {}) });
    if (counting) (client as unknown as { $on(e: string, cb: (q: { duration: number; query?: string }) => void): void }).$on("query", (q) => console.log(`[dbq] ${q.duration}ms ${(q.query ?? "").replace(/\s+/g, " ").slice(0, 120)}`));
    return withSearchPath(client as unknown as RawCapable, schema) as unknown as typeof client;
  },
  async probe(client, schema, timeoutMs) {
    const run = (client as { $queryRawUnsafe<T>(sql: string, ...v: unknown[]): Promise<T> }).$queryRawUnsafe<{ ok: boolean }[]>("select to_regclass($1) is not null as ok", `${schema}.role`);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error("probe timed out"), { name: "TimeoutError" })), timeoutMs); });
    try {
      const rows = await Promise.race([run, timeout]);
      return { schemaPresent: rows[0]?.ok === true };
    } finally {
      clearTimeout(timer);
      run.catch(() => undefined); // a query that loses the race must not surface as an unhandled rejection
    }
  },
};

export function createDb(env: EnvRecord = process.env, factories: DbFactories = defaultDbFactories, schema = DB_SCHEMA): Db {
  const url = env.DATABASE_URL;
  if (!url) {
    return { mode: "memory", schema, client: async () => null, ping: async () => ({ reachable: false, schemaPresent: false, latencyMs: 0, error: "DATABASE_URL not set (memory mode)" }), close: async () => undefined };
  }
  let client: Promise<{ $disconnect(): Promise<void> }> | undefined;
  const getClient = () => (client ??= factories.createPrisma(url, schema, Number(env.DATABASE_POOL_MAX) || undefined));
  return {
    mode: "prisma",
    schema,
    client: getClient,
    async ping() {
      const t0 = Date.now();
      try {
        // The health probe reuses the application's client and pool: it must never open connections of its own.
        const { schemaPresent } = await factories.probe(await getClient(), schema, 3000);
        return { reachable: true, schemaPresent, latencyMs: Date.now() - t0 };
      } catch (e) {
        // Never echo the driver message: it can contain the host or user name.
        return { reachable: false, schemaPresent: false, latencyMs: Date.now() - t0, error: e instanceof Error ? e.name : "error" };
      }
    },
    async close() {
      if (client) await (await client).$disconnect();
      client = undefined;
    },
  };
}
