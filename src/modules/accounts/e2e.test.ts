import { afterEach, describe, expect, it } from "vitest";
import { e2eOutbox } from "./e2e";

describe("e2eOutbox gate", () => {
  const prev = { ...process.env };
  afterEach(() => { process.env = { ...prev }; });
  it("is closed unless E2E_AUTH is on and not production", () => {
    delete process.env.E2E_AUTH;
    expect(e2eOutbox()).toBeNull();
    process.env.E2E_AUTH = "1";
    expect(e2eOutbox()).not.toBeNull();
    (process.env as Record<string, string>).NODE_ENV = "production";
    expect(e2eOutbox()).toBeNull();
  });
});

describe("e2eSeedUser", () => {
  const prev = { ...process.env };
  afterEach(() => { process.env = { ...prev }; });
  it("is closed by default and seeds a legacy-hash user that can log in", async () => {
    const { e2eSeedUser } = await import("./e2e");
    const { realStore } = await import("./real");
    const bcrypt = (await import("bcryptjs")).default;
    delete process.env.E2E_AUTH;
    expect(await e2eSeedUser({ email: "a@example.test", password: "password123" })).toBeNull();
    process.env.E2E_AUTH = "1";
    const legacyHash = (await bcrypt.hash("old pw", 4)).replace(/^\$2[ab]\$/, "$2y$");
    const u = await e2eSeedUser({ email: "Legacy@Example.test", legacyHash });
    expect(u?.email).toBe("legacy@example.test");
    const rec = await realStore().users.byEmail("legacy@example.test");
    expect(rec?.passwordHash).toBe(legacyHash);
    await expect(e2eSeedUser({ email: "bad", roles: ["root"] })).rejects.toThrow();
  });
});

describe("shared state across bundle copies", () => {
  it("a second copy of the module (dev bundler duplication) sees the same store and outbox", async () => {
    const { vi } = await import("vitest");
    const a = await import("./real");
    vi.resetModules();
    const b = await import("./real");
    expect(b).not.toBe(a);
    expect(b.realStore()).toBe(a.realStore());
    expect(b.getMailers()).toBe(a.getMailers());
  });
});
