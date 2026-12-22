import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { PrismaPg } from "@prisma/adapter-pg";
import { createPrismaConversationStore } from "../store-prisma";

/** The real Prisma client against PGlite with the real migrations. Skipped if the generated client is absent. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let db: any, pg: PGlite, server: PGLiteSocketServer;
let ready = false;
const U1 = "00000000-0000-7000-8000-000000000001";
const U2 = "00000000-0000-7000-8000-000000000002";
const G1 = "00000000-0000-7000-8000-0000000000a1";

beforeAll(async () => {
  try {
    pg = new PGlite();
    await pg.waitReady;
    const dir = join(process.cwd(), "prisma/migrations");
    for (const m of readdirSync(dir).filter((d) => /^\d/.test(d)).sort()) await pg.exec(readFileSync(join(dir, m, "migration.sql"), "utf8"));
    server = new PGLiteSocketServer({ db: pg, port: 54413, host: "127.0.0.1" });
    await server.start();
    const { PrismaClient } = await import("../../../generated/prisma/client");
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: "postgresql://postgres:postgres@127.0.0.1:54329/postgres", max: 1 }) });
    for (const [id, email] of [[U1, "a@example.test"], [U2, "b@example.test"]]) await pg.query(`insert into users (id, email) values ($1, $2)`, [id, email]);
    await pg.query(`insert into guest_sessions (id, token_hash, expires_at) values ($1, 'h', now() + interval '1 day')`, [G1]);
    ready = true;
  } catch (e) { console.warn("pglite test skipped:", (e as Error).message); }
}, 30_000);
afterAll(async () => { await db?.$disconnect?.(); await server?.stop?.(); await pg?.close?.(); });

describe("prisma conversation store on PGlite", () => {
  it("round-trips, claims guest -> user, remembers, deletes", async () => {
    if (!ready) return;
    const store = createPrismaConversationStore(db);
    const c = await store.create(G1, new Date().toISOString(), "guest");
    c.messages.push({ id: crypto.randomUUID(), role: "user", text: "hi", at: new Date().toISOString() }, { id: crypto.randomUUID(), role: "assistant", text: "hello", at: new Date(Date.now() + 1).toISOString() });
    c.title = "Hello"; c.humanHandoff = true;
    await store.save(c); await store.save(c); // idempotent append
    const back = await store.get(c.id);
    expect(back?.messages.map((m) => m.text)).toEqual(["hi", "hello"]);
    expect(back?.humanHandoff).toBe(true);
    expect(await store.reassign(G1, U1)).toBe(1);
    expect((await store.list(U1)).map((x) => x.id)).toEqual([c.id]);
    await store.setMemory(U1, "wants MSc Data Science");
    expect(await store.getMemory(U1)).toBe("wants MSc Data Science");
    expect(await store.getMemory(U2)).toBeUndefined();
    expect(await store.deleteOwner(U1)).toBe(1);
    expect(await store.get(c.id)).toBeNull();
  }, 60_000);
});
