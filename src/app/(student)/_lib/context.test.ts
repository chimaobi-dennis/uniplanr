import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ apis: {} as Record<string, Record<string, (...a: unknown[]) => unknown>>, redirect: vi.fn((to: string) => { throw new Error(`REDIRECT ${to}`); }) }));
vi.mock("@/app/(student)/_lib/apis", () => ({ apis: async () => h.apis }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({ redirect: h.redirect }));

import { loadStudent, requireStudent } from "./context";

const actor = { userId: "u1", roles: ["student"] };
const defer = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };

describe("loadStudent", () => {
  beforeEach(() => { h.redirect.mockClear(); });

  it("starts the independent reads together instead of one after another", async () => {
    const started: string[] = [];
    const gates = { profile: defer<null>(), entitlements: defer<{ plan: string }>(), inbox: defer<number>(), guide: defer<null>() };
    const gated = <K extends keyof typeof gates>(k: K) => () => { started.push(k); return gates[k].promise; };
    h.apis = {
      accounts: { requireUser: async () => actor, getProfile: gated("profile") },
      billing: { getEntitlements: gated("entitlements") },
      notifications: { unreadCount: gated("inbox") },
      guides: { getGuide: gated("guide") },
    };
    const pending = loadStudent("/dashboard");
    await new Promise((r) => setTimeout(r, 0));
    expect(started.sort()).toEqual(["entitlements", "guide", "inbox", "profile"]); // nothing has resolved yet
    gates.profile.resolve(null); gates.entitlements.resolve({ plan: "free" }); gates.inbox.resolve(4); gates.guide.resolve(null);
    expect(await pending).toMatchObject({ userId: "u1", profile: null, guide: null, entitlements: { plan: "free" }, unread: { inbox: 4, advisor: 0 }, timeZone: "UTC" });
  });

  it("a signed-out visitor is sent to sign in with the page they wanted; other errors are not swallowed", async () => {
    h.apis = { accounts: { requireUser: async () => { throw Object.assign(new Error("no session"), { code: "unauthenticated" }); } } };
    await expect(loadStudent("/plan/abc")).rejects.toThrow("REDIRECT /login?next=%2Fplan%2Fabc");
    await expect(requireStudent()).rejects.toThrow("REDIRECT /login?next=%2Fdashboard");
    h.apis = { accounts: { requireUser: async () => { throw new Error("database down"); } } };
    await expect(requireStudent()).rejects.toThrow("database down");
    expect(h.redirect).toHaveBeenCalledTimes(2);
  });
});
