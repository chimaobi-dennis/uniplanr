import { afterEach, describe, expect, it, vi } from "vitest";
import { fixtureEditions } from "@/modules/catalog";
import { CompositionError, MODULE_NAMES, appEnv, assertProductionReady, productionProblems, productionWarnings, resolveModes } from "../config";
import { createContainer, type Container } from "../container";
import { createDb } from "../db";
import { moduleMode } from "@/modules/_shared/select";

const allReal = Object.fromEntries(MODULE_NAMES.map((n) => [`MODULE_${n.toUpperCase()}`, "real"]));
const prodEnv = {
  NODE_ENV: "production", APP_ENV: "production", DATABASE_URL: "postgres://u:p@h/db", AUTH_SECRET: "x".repeat(40), APP_URL: "https://uniplanr.example", ANTHROPIC_API_KEY: "k",
  CRYPTO_MASTER_KEY: "m".repeat(44), BREVO_API_KEY: "b", INNGEST_EVENT_KEY: "e", INNGEST_SIGNING_KEY: "s", ...allReal,
};

describe("module mode resolution", () => {
  it("defaults: fake outside production, real in production", () => {
    expect(Object.values(resolveModes({ NODE_ENV: "development" }))).toEqual(MODULE_NAMES.map(() => "fake"));
    expect(Object.values(resolveModes({ NODE_ENV: "production" }))).toEqual(MODULE_NAMES.map(() => "real"));
  });
  it("MODULE_<NAME> beats MODULE_ALL beats the default", () => {
    const m = resolveModes({ NODE_ENV: "production", MODULE_ALL: "fake", MODULE_BILLING: "real" });
    expect(m.billing).toBe("real");
    expect(m.chat).toBe("fake");
  });
  it("agrees with the modules' own selector", () => {
    for (const [k, v] of [["MODULE_ALL", "real"], ["MODULE_AI", "fake"]] as const) vi.stubEnv(k, v);
    for (const n of MODULE_NAMES) expect(resolveModes(process.env)[n]).toBe(moduleMode(n));
    vi.unstubAllEnvs();
  });
  it("APP_ENV wins over NODE_ENV", () => {
    expect(appEnv({ NODE_ENV: "production", APP_ENV: "staging" })).toBe("staging");
    expect(appEnv({ NODE_ENV: "production" })).toBe("production");
  });
});

describe("production guard", () => {
  it("a complete real production env has no problems", () => expect(productionProblems({ env: prodEnv })).toEqual([]));
  it("fails loudly naming each fake module", () => {
    const env = { ...prodEnv, MODULE_CHAT: "fake", MODULE_DOCUMENTS: "fake" };
    expect(() => assertProductionReady({ env })).toThrow(CompositionError);
    try { assertProductionReady({ env }); } catch (e) {
      const p = (e as CompositionError).problems.join("\n");
      expect(p).toContain('"chat" is fake');
      expect(p).toContain('"documents" is fake');
    }
  });
  it("catches MODULE_ALL=fake, missing secrets, E2E shortcut and in-memory persistence", () => {
    const p = productionProblems({ env: { NODE_ENV: "production", MODULE_ALL: "fake", E2E_AUTH: "true" }, memoryBacked: ["chat"] }).join("\n");
    for (const s of ["is fake", "DATABASE_URL", "AUTH_SECRET", "E2E_AUTH", "APP_URL", "no persistent repository"]) expect(p).toContain(s);
  });
  it("D8: AI, Brevo, Inngest, storage and Turnstile keys are warnings, never start blockers", () => {
    const { ANTHROPIC_API_KEY: _a, BREVO_API_KEY: _b, INNGEST_EVENT_KEY: _e, INNGEST_SIGNING_KEY: _s, ...core } = prodEnv;
    expect(productionProblems({ env: core, memoryBacked: ["matching"] })).toEqual([]);
    const w = productionWarnings({ env: core }).join("\n");
    for (const s of ["ai:", "notifications:", "jobs:", "documents:", "auth:"]) expect(w).toContain(s);
    expect(w).not.toMatch(/postgres:|xxxx/); // names only
  });
  it("does not fire in staging, in development, or during next build", () => {
    expect(() => assertProductionReady({ env: { NODE_ENV: "production", APP_ENV: "staging", MODULE_ALL: "fake" } })).not.toThrow();
    expect(() => assertProductionReady({ env: { NODE_ENV: "development" } })).not.toThrow();
    expect(() => assertProductionReady({ env: { NODE_ENV: "production", MODULE_ALL: "fake", NEXT_PHASE: "phase-production-build" } })).not.toThrow();
    expect(() => assertProductionReady({ env: { NODE_ENV: "production", MODULE_ALL: "fake", SKIP_ENV_VALIDATION: "1" } })).not.toThrow();
  });
  it("createContainer refuses to start in production with a fake module", async () => {
    await expect(createContainer({ env: { ...prodEnv, MODULE_AI: "fake" } })).rejects.toBeInstanceOf(CompositionError);
  });
});

describe("container (fakes)", () => {
  let c: Container | undefined;
  afterEach(async () => { await c?.dispose(); c = undefined; vi.unstubAllEnvs(); });

  it("resolves every module to its fake and skips configure", async () => {
    c = await createContainer({ env: { NODE_ENV: "test", MODULE_ALL: "fake" } });
    for (const n of MODULE_NAMES) { expect(c.modes[n]).toBe("fake"); expect(c.apis[n]).toBeTruthy(); }
    expect(c.wiring.filter((s) => s.step.startsWith("configure:")).every((s) => s.status === "skipped")).toBe(true);
    expect(c.db.mode).toBe("memory");
    expect(c.memoryBacked).toEqual([]);
  });

  it("catalog.publishEdition emits edition.published and revalidates the catalogue tags", async () => {
    const revalidate = vi.fn();
    c = await createContainer({ env: { NODE_ENV: "test", MODULE_ALL: "fake" }, revalidate });
    const seen: unknown[] = [];
    c.events.on("edition.published", (p) => { seen.push(p); });
    const id = fixtureEditions[0]!.id;
    await c.apis.catalog.publishEdition(id, "admin-1");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ editionId: id, actorId: "admin-1" });
    expect(revalidate).toHaveBeenCalledWith("catalog");
    expect(revalidate).toHaveBeenCalledWith(`edition:${id}`);
  });
});

describe("container (real wiring with stubbed modules)", () => {
  const stubApi = (extra: Record<string, unknown> = {}) => ({ ...extra });

  it("calls configure<Name>(deps) in dependency order and cross-wires accounts", async () => {
    const order: string[] = [];
    const ns = (name: string, extra: Record<string, unknown> = {}) => ({ [`configure${name[0]!.toUpperCase()}${name.slice(1)}`]: (d: { dbMode: string }) => { order.push(name); expect(d.dbMode).toBe("memory"); }, ...extra });
    const setPermissionChecker = vi.fn(), setAuditWriter = vi.fn(), registerParticipant = vi.fn();
    const admin = { can: vi.fn(async () => true), audit: { record: vi.fn(async () => ({})) } };
    const loaders = Object.fromEntries(MODULE_NAMES.map((n) => [n, () => stubApi(n === "accounts" ? { setPermissionChecker, setAuditWriter, registerParticipant } : n === "admin" ? admin : {})]));
    const namespaces = Object.fromEntries(MODULE_NAMES.map((n) => [n, ns(n, ["chat", "billing"].includes(n) ? { getDataParticipant: () => ({ name: n }) } : {})]));
    const c = await createContainer({ env: { NODE_ENV: "test", ...allReal }, loaders: loaders as never, namespaces: namespaces as never, skipGuard: true });
    expect(order).toEqual(["billing", "ai", "knowledge", "catalog", "matching", "guides", "ingestion", "notifications", "documents", "chat", "admin", "accounts"]);
    expect(setPermissionChecker).toHaveBeenCalledOnce();
    expect(setAuditWriter).toHaveBeenCalledOnce();
    expect(registerParticipant.mock.calls.map((x) => (x[0] as { name: string }).name).sort()).toEqual(["billing", "chat"]);
    // the checker handed to accounts is admin.can
    await (setPermissionChecker.mock.calls[0]![0] as (a: unknown, p: string) => Promise<boolean>)({ id: "u" }, "users.read");
    expect(admin.can).toHaveBeenCalled();
    expect(c.memoryBacked).toEqual([]);
    await c.dispose();
  });

  it("reports real modules without configure hook as in-memory, and the guard then refuses production", async () => {
    const loaders = Object.fromEntries(MODULE_NAMES.map((n) => [n, () => stubApi()]));
    const c = await createContainer({ env: { ...prodEnv, NODE_ENV: "test" }, loaders: loaders as never, namespaces: Object.fromEntries(MODULE_NAMES.map((n) => [n, {}])) as never, skipGuard: true, db: createDb({}) });
    expect(c.memoryBacked.length).toBe(MODULE_NAMES.length);
    expect(c.problems().join()).toContain("no persistent repository");
    await c.dispose();
  });

  it("a real module that fails to construct stops start-up", async () => {
    const loaders = { ai: () => { throw new Error("no real implementation yet"); } };
    await expect(createContainer({ env: { NODE_ENV: "test", ...allReal }, loaders: loaders as never, skipGuard: true })).rejects.toThrow(/Module "ai" is real/);
  });
});

describe("db", () => {
  it("memory mode without DATABASE_URL", async () => {
    const db = createDb({});
    expect(db.mode).toBe("memory");
    expect(await db.client()).toBeNull();
    expect((await db.ping()).reachable).toBe(false);
  });
  it("prisma mode: schema uniplanr is passed to the adapter, ping reports presence and never leaks driver errors", async () => {
    const createPrisma = vi.fn(async () => ({ $disconnect: vi.fn(async () => undefined) }));
    const probe = vi.fn(async () => ({ schemaPresent: true }));
    const db = createDb({ DATABASE_URL: "postgres://u:p@h/db" }, { createPrisma, probe });
    await db.client(); await db.client();
    expect(createPrisma).toHaveBeenCalledTimes(1);
    expect(createPrisma).toHaveBeenCalledWith("postgres://u:p@h/db", "uniplanr", undefined);
    expect(await db.ping()).toMatchObject({ reachable: true, schemaPresent: true });
    await db.ping();
    // The probe runs on the one shared client: pinging never builds another client or pool.
    expect(createPrisma).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(probe).toHaveBeenLastCalledWith(await db.client(), "uniplanr", 3000);
    probe.mockRejectedValueOnce(new Error("connect ECONNREFUSED secret-host:5432"));
    const bad = await db.ping();
    expect(bad.reachable).toBe(false);
    expect(JSON.stringify(bad)).not.toContain("secret-host");
  });
  it("the default probe queries through the shared client and gives up after its timeout", async () => {
    const { defaultDbFactories } = await import("../db");
    const calls: unknown[][] = [];
    const client = { $queryRawUnsafe: async (...a: unknown[]) => { calls.push(a); return [{ ok: true }]; } };
    expect(await defaultDbFactories.probe(client, "uniplanr", 1000)).toEqual({ schemaPresent: true });
    expect(calls).toEqual([["select to_regclass($1) is not null as ok", "uniplanr.role"]]);
    const hung = { $queryRawUnsafe: () => new Promise(() => undefined) };
    await expect(defaultDbFactories.probe(hung, "uniplanr", 20)).rejects.toMatchObject({ name: "TimeoutError" });
  });
});

describe("withSearchPath", () => {
  it("runs raw calls in one transaction that starts with SET LOCAL search_path, and passes everything else through", async () => {
    const { withSearchPath } = await import("../db");
    const log: string[] = [];
    const client = {
      $transaction: async (ops: unknown[]) => Promise.all(ops),
      $executeRawUnsafe: async (sql: string) => { log.push(`exec:${sql}`); return 0; },
      $queryRawUnsafe: async (sql: string, ...v: unknown[]) => { log.push(`query:${sql}:${v.join(",")}`); return [{ ok: true }]; },
      $queryRaw: async () => { log.push("tagged"); return []; },
      $disconnect: async () => { log.push("disconnect"); },
    } as never;
    const wrapped = withSearchPath(client, "uniplanr") as unknown as { $queryRawUnsafe(s: string, ...v: unknown[]): Promise<unknown>; $queryRaw(): Promise<unknown>; $disconnect(): Promise<void> };
    expect(await wrapped.$queryRawUnsafe("select 1 from ai_provider where id=$1", "x")).toEqual([{ ok: true }]);
    expect(log[0]).toBe('exec:SET LOCAL search_path TO "uniplanr", public');
    expect(log[1]).toBe("query:select 1 from ai_provider where id=$1:x");
    await wrapped.$queryRaw();
    expect(log.slice(-2)).toEqual(['exec:SET LOCAL search_path TO "uniplanr", public', "tagged"]);
    await wrapped.$disconnect();
    expect(log.at(-1)).toBe("disconnect");
  });
});
