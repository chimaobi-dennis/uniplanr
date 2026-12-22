import { beforeEach, describe, expect, it } from "vitest";
import type { Role } from "@/contracts";
import { createAdminRuntime, resetAdminRuntime } from "@/modules/admin";
import { resetCatalogMemory } from "@/modules/catalog";
import { getGuides } from "@/modules/guides";
import { resetStore } from "../../catalog/_lib/store";
import * as steps from "../actions";
import { mapForScope } from "../_lib/scope";

let role: Role | null = null;
beforeEach(() => {
  resetStore(); resetCatalogMemory(); role = "catalog_manager";
  resetAdminRuntime(createAdminRuntime({ users: 5, getSession: async () => (role ? { id: "s", userId: "u_manager", anonymousId: null, roles: [role], twoFactorVerified: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() } : null) }));
});
async function call(fn: (prev: { ok: boolean }, fd: FormData) => Promise<unknown>, body: Record<string, string>): Promise<string> {
  const fd = new FormData();
  for (const [k, v] of Object.entries(body)) fd.set(k, v);
  try {
    const r = (await fn({ ok: true }, fd)) as { ok?: boolean; formError?: string } | undefined;
    // An error is returned (the form keeps its values); show it as the old ?error= string so assertions read the same.
    if (r && r.ok === false) return `error=${r.formError ?? ""}`;
  } catch (e) {
    const d = (e as { digest?: string }).digest;
    if (d?.startsWith("NEXT_REDIRECT")) return decodeURIComponent(d.split(";")[2]);
    throw e;
  }
  throw new Error("no redirect");
}

describe("steps by scope: create, override, hide, copy", { timeout: 30_000 }, () => {
  it("a Visa step needs a country; with one it is saved country-scoped as a draft", async () => {
    expect(await call(steps.createStep, { trackKey: "visa", title: "Book the embassy appointment" })).toMatch(/error=.*destination country/);
    const url = await call(steps.createStep, { trackKey: "visa", title: "Book the embassy appointment", scopeLevel: "destination", country: "se" });
    expect(url).toMatch(/\/admin\/steps\/.+ok=1/);
    const t = (await getGuides().listTemplates({ trackKey: "visa" })).find((x) => x.title === "Book the embassy appointment")!;
    expect(t.scope).toMatchObject({ level: "destination", country: "SE", mode: "add" });
    expect(t.status).toBe("draft");
  });
  it("a Visa step defaulted to Global is moved to Country, which still needs one", async () => {
    expect(await call(steps.createStep, { trackKey: "visa", title: "X step", scopeLevel: "global" })).toMatch(/error=/);
  });
  it("override and hide create drafts at the viewed scope and do not touch the inherited step", async () => {
    const guides = getGuides();
    const base = (await guides.listTemplates({ trackKey: "admission" })).find((t) => t.scope.level === "global" && t.status === "published")!;
    const o = await call(steps.overrideStep, { id: base.id, mode: "override", scopeLevel: "destination", country: "SE", back: "/admin/steps?track=admission" });
    expect(o).toMatch(/\/admin\/steps\/.+ok=1/);
    const h = await call(steps.overrideStep, { id: base.id, mode: "hide", scopeLevel: "university", targetId: "u-lund", back: "/admin/steps?track=admission" });
    expect(h).toMatch(/^\/admin\/steps\?track=admission/);
    const all = await guides.listTemplates();
    const ov = all.find((t) => t.key === base.key && t.scope.level === "destination")!;
    const hide = all.find((t) => t.key === base.key && t.scope.level === "university")!;
    expect(ov).toMatchObject({ status: "draft", scope: { mode: "override", country: "SE", overridesTemplateKey: base.key } });
    expect(hide.scope.mode).toBe("hide");
    expect(all.find((t) => t.id === base.id)?.status).toBe("published");
    // students see nothing new until published
    expect(mapForScope(all, "admission", { level: "destination", country: "SE" }, {}, { studentOnly: true }).find((r) => r.key === base.key)?.from).toBe("global");
    // doing it twice does not duplicate
    await call(steps.overrideStep, { id: base.id, mode: "override", scopeLevel: "destination", country: "SE" });
    expect((await guides.listTemplates()).filter((t) => t.key === base.key && t.scope.level === "destination")).toHaveLength(1);
  });
  it("copy steps from another country makes drafts and skips what exists", async () => {
    const guides = getGuides();
    await call(steps.createStep, { trackKey: "visa", title: "Residence permit form", scopeLevel: "destination", country: "SE" });
    const seCount = (await guides.listTemplates({ trackKey: "visa" })).filter((t) => t.scope.country === "SE").length;
    expect(seCount).toBeGreaterThanOrEqual(1);
    const url = await call(steps.copyCountrySteps, { from: "SE", to: "NL", trackKey: "visa" });
    expect(url).toMatch(new RegExp(`copied=${seCount}&to=NL`));
    const nl = (await guides.listTemplates({ trackKey: "visa" })).filter((t) => t.scope.country === "NL");
    expect(nl).toHaveLength(seCount);
    expect(nl.every((t) => t.status === "draft")).toBe(true);
    expect(await call(steps.copyCountrySteps, { from: "SE", to: "NL", trackKey: "visa" })).toMatch(/copied=0/);
    expect(await call(steps.copyCountrySteps, { from: "SE", to: "SE" })).toMatch(/error=/);
  });
  it("a contributor without steps.edit cannot create scoped steps", async () => {
    role = "support_agent" as Role;
    expect(await call(steps.createStep, { trackKey: "visa", title: "Nope", scopeLevel: "destination", country: "SE" })).toMatch(/error=/);
  });
});
