import { beforeEach, describe, expect, it } from "vitest";
import type { Role } from "@/contracts";
import { createAdminRuntime, resetAdminRuntime } from "@/modules/admin";
import { getCatalog, resetCatalogMemory } from "@/modules/catalog";
import { resetStore } from "../catalog/_lib/store";
import { saveRouting } from "../payments/actions";
import { saveCountry } from "./actions";

async function run(fn: (p: { ok: boolean }, fd: FormData) => Promise<unknown>, body: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(body)) fd.set(k, v);
  try { return (await fn({ ok: true }, fd)) as { ok?: boolean; formError?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> } | undefined; } catch (e) {
    const d = (e as { digest?: string }).digest;
    if (d?.startsWith("NEXT_REDIRECT")) return { ok: true, formError: undefined, redirect: decodeURIComponent(d.split(";")[2]) } as never;
    throw e;
  }
}
let role: Role | null = null;
beforeEach(() => {
  resetStore(); resetCatalogMemory(); role = null;
  resetAdminRuntime(createAdminRuntime({ users: 5, getSession: async () => (role ? { id: "s", userId: `u_${role}`, anonymousId: null, roles: [role], twoFactorVerified: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() } : null) }));
});

describe("Admin > Countries", () => {
  it("owner and admin can enable a study destination; it then appears in the shared destination list", async () => {
    role = "admin";
    expect((await getCatalog().listStudyDestinations()).map((c) => c.code)).toEqual(["SE"]);
    const r = await run(saveCountry, { iso: "no", name: "Norway", continent: "Europe", phoneCode: "+47", isStudyDestination: "on", reason: "Enable Norway" });
    expect(r).toMatchObject({ ok: true });
    expect((await getCatalog().listStudyDestinations()).map((c) => c.code)).toEqual(["NO", "SE"]);
    // switching it off again removes it from the pickers but keeps the row
    await run(saveCountry, { iso: "NO", name: "Norway", reason: "Not ready yet" });
    expect((await getCatalog().listStudyDestinations()).map((c) => c.code)).toEqual(["SE"]);
    expect((await getCatalog().listCountries()).some((c) => c.code === "NO")).toBe(true);
  });
  it("a new country can be added, and a bad form keeps what was typed with field errors", async () => {
    role = "owner";
    expect(await run(saveCountry, { iso: "IS", name: "Iceland", isStudyDestination: "on", reason: "Add Iceland" })).toMatchObject({ ok: true });
    expect((await getCatalog().listStudyDestinations()).some((c) => c.code === "IS")).toBe(true);
    const bad = await run(saveCountry, { iso: "ICE", name: "", phoneCode: "46", reason: "x" });
    expect(bad).toMatchObject({ ok: false, fieldErrors: expect.objectContaining({ iso: expect.any(String) }) });
    expect(bad?.fieldErrors).toEqual(expect.objectContaining({ name: expect.any(String), reason: expect.any(String) }));
    expect(bad?.values).toMatchObject({ iso: "ICE", phoneCode: "46" });
  });
  it("other staff roles and signed-out callers are refused and nothing changes", async () => {
    for (const r of ["support", "catalog_manager", "content_editor", "advisor"] as Role[]) {
      role = r;
      expect((await run(saveCountry, { iso: "NO", name: "Norway", isStudyDestination: "on", reason: "Enable Norway" }))?.formError).toMatch(/Not allowed/);
    }
    role = null;
    expect((await run(saveCountry, { iso: "NO", name: "Norway", isStudyDestination: "on", reason: "Enable Norway" }))?.formError).toMatch(/Sign in/);
    expect((await getCatalog().listStudyDestinations()).map((c) => c.code)).toEqual(["SE"]);
  });
  it("payment routing only accepts countries from the list", async () => {
    role = "owner";
    const bad = await run(saveRouting, { countries: "SE,QQ", providers: "stripe", reason: "Routing test" });
    expect(bad?.formError).toMatch(/Unknown country code: QQ/);
  });
});
