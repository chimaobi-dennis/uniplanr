import { beforeEach, describe, expect, it, vi } from "vitest";
import { CompositionError } from "@/server/config";

const h = vi.hoisted(() => ({ container: null as unknown, fail: null as unknown }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/server/container", () => ({ getContainer: async () => { if (h.fail) throw h.fail; return h.container; } }));

import { GET } from "./route";

const NOW = new Date("2026-12-25T10:00:00Z");
type Session = { userId: string; roles: string[]; twoFactorVerified: boolean; expiresAt: string } | null;
function container(session: Session | (() => never), over: Record<string, unknown> = {}) {
  return {
    appEnv: "production", modes: { accounts: "real" }, wiring: [], memoryBacked: [], problems: () => [],
    db: { mode: "prisma", schema: "uniplanr", ping: async () => ({ reachable: true, schemaPresent: true, latencyMs: 7 }) },
    deps: { now: () => NOW },
    apis: { accounts: { getSession: async () => (typeof session === "function" ? session() : session) } },
    ...over,
  };
}
const staff = (over: Partial<NonNullable<Session>> = {}): Session => ({ userId: "u-admin", roles: ["admin"], twoFactorVerified: true, expiresAt: "2026-12-25T12:00:00Z", ...over });
const call = async () => { const r = await GET(); return { status: r.status, body: (await r.json()) as Record<string, unknown>, cache: r.headers.get("Cache-Control") }; };

describe("GET /api/health", () => {
  beforeEach(() => { h.fail = null; vi.spyOn(console, "error").mockImplementation(() => undefined); });

  it("an anonymous caller gets the status word and nothing else", async () => {
    h.container = container(null);
    const r = await call();
    expect(r).toMatchObject({ status: 200, cache: "no-store" });
    expect(Object.keys(r.body)).toEqual(["status"]);
  });

  it("a student, staff without 2FA, an expired session and a role without system.read also get only the status", async () => {
    for (const s of [staff({ roles: ["student"] }), staff({ twoFactorVerified: false }), staff({ expiresAt: "2026-12-25T09:00:00Z" }), staff({ roles: ["advisor"] })]) {
      h.container = container(s);
      expect(Object.keys((await call()).body), JSON.stringify(s)).toEqual(["status"]);
    }
    h.container = container(() => { throw new Error("session store down"); });
    expect(Object.keys((await call()).body)).toEqual(["status"]);
  });

  it("staff with system.read and 2FA get the full report", async () => {
    h.container = container(staff());
    const r = await call();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ appEnv: "production", db: { mode: "prisma", reachable: true }, modules: expect.any(Object), wiring: expect.any(Object) });
  });

  it("503 with only the status when the database is unreachable or the container cannot start", async () => {
    h.container = container(null, { db: { mode: "prisma", schema: "uniplanr", ping: async () => ({ reachable: false, schemaPresent: false, latencyMs: 3000, error: "TimeoutError" }) } });
    expect(await call()).toMatchObject({ status: 503, body: { status: "down" } });
    h.fail = new CompositionError(["DATABASE_URL is required in production"]);
    const r = await call();
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ status: "down" });
  });
});
