import { beforeEach, describe, expect, it } from "vitest";
import { createAdminRuntime, getAdminRuntime, resetAdminRuntime } from "@/modules/admin";
import { getCatalog, resetCatalogMemory } from "@/modules/catalog";
import { resetStore } from "../_lib/store";
import * as catalog from "../actions";
import * as ingestion from "../../ingestion/actions";
import { activeHref } from "../../../_ui/nav-active";
import { hrefWith } from "../../../_ui";

beforeEach(() => {
  resetStore(); resetCatalogMemory();
  resetAdminRuntime(createAdminRuntime({ users: 5, getSession: async () => ({ id: "s", userId: "u_manager", anonymousId: null, roles: ["catalog_manager"], twoFactorVerified: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }) }));
});

type Result = { error?: string; redirect?: string };
async function call(fn: (prev: { ok: boolean }, fd: FormData) => Promise<unknown>, body: Record<string, string>): Promise<Result> {
  const fd = new FormData();
  for (const [k, v] of Object.entries(body)) fd.set(k, v);
  try {
    const r = (await fn({ ok: true }, fd)) as { ok?: boolean; formError?: string; fieldErrors?: Record<string, string> } | undefined;
    if (r && r.ok === false) return { error: `${r.formError ?? ""} ${Object.values(r.fieldErrors ?? {}).join(" ")}` };
  } catch (e) {
    const d = (e as { digest?: string }).digest;
    if (d?.startsWith("NEXT_REDIRECT")) return { redirect: decodeURIComponent(d.split(";")[2]!) };
    throw e;
  }
  return {};
}
const TICK = /Tick the confirmation box/;

describe("wide-reaching catalogue actions refuse to run without the confirmation tick (checked on the server)", () => {
  it("merging programmes: nothing moves without the tick; with it the first survives and the reason is still required", async () => {
    const cat = getCatalog();
    const body = { keepId: "prog_ds", dropId: "prog_sd", reason: "same programme listed twice" };
    expect((await call(catalog.mergePrograms, body)).error).toMatch(TICK);
    expect((await call(catalog.mergePrograms, { ...body, confirm: "no" })).error).toMatch(TICK);
    expect((await cat.listPrograms()).map((p) => p.id).sort()).toEqual(["prog_ds", "prog_sd"]);
    expect((await cat.getEditionAdmin("ed_sd_ht2027"))?.view.program.id).toBe("prog_sd");
    expect((await call(catalog.mergePrograms, { keepId: "prog_ds", dropId: "prog_sd", confirm: "yes" })).error).toBeTruthy(); // reason still required
    // what the confirmation screen shows is what the merge then does
    expect(await getAdminRuntime().catalogLists.programmeMergeImpact("prog_ds", "prog_sd")).toMatchObject({ keep: { name: "Data Science (MSc)" }, drop: { name: "Sustainable Design (MSc)" }, moving: 1 });
    expect((await call(catalog.mergePrograms, { ...body, confirm: "yes" })).redirect).toMatch(/ok=1/);
    expect((await cat.getEditionAdmin("ed_sd_ht2027"))?.view.program.id).toBe("prog_ds");
  });
  it("merging universities: nothing moves without the tick", async () => {
    const cat = getCatalog();
    const body = { keepId: "uni_nordtest", dropId: "uni_vastra", reason: "duplicate university" };
    expect((await call(catalog.mergeUniversities, body)).error).toMatch(TICK);
    expect((await cat.listPrograms()).find((p) => p.id === "prog_sd")?.universityId).toBe("uni_vastra");
    expect(await getAdminRuntime().catalogLists.universityMergeImpact("uni_nordtest", "uni_vastra")).toMatchObject({ keep: { name: "Nordtest University" }, drop: { name: "Västra Synthetic Institute" }, moving: 1 });
    expect((await call(catalog.mergeUniversities, { ...body, confirm: "yes" })).redirect).toMatch(/ok=1/);
    expect((await cat.listPrograms()).find((p) => p.id === "prog_sd")?.universityId).toBe("uni_nordtest");
  });
  it("bulk status: no edition changes without the tick", async () => {
    const cat = getCatalog();
    const body = { ids: "ed_ds_ht2027,ed_sd_ht2027", status: "closed", reason: "round ended" };
    expect((await call(catalog.bulkStatus, body)).error).toMatch(TICK);
    expect((await cat.getEditionAdmin("ed_ds_ht2027"))?.view.edition.status).toBe("open");
    expect((await call(catalog.bulkStatus, { ...body, confirm: "yes" })).redirect).toMatch(/ok=1/);
    expect((await cat.getEditionAdmin("ed_sd_ht2027"))?.view.edition.status).toBe("closed");
  });
  it("bulk accept needs the tick and the number that was shown", async () => {
    expect((await call(ingestion.bulkAccept, { reason: "expected changes", expected: "0" })).error).toMatch(TICK);
    expect((await call(ingestion.bulkAccept, { reason: "expected changes", confirm: "yes" })).error).toMatch(/confirmation step/);
    expect((await call(ingestion.bulkAccept, { reason: "expected changes", confirm: "yes", expected: "3" })).error).toMatch(/would now accept 0 items, but you confirmed 3/);
    expect((await call(ingestion.bulkAccept, { reason: "expected changes", confirm: "yes", expected: "0" })).redirect).toMatch(/accepted=0/);
  });
});

describe("the catalogue list the pages read is paged", () => {
  it("returns one page and the full count, with the filters applied before paging", async () => {
    const lists = getAdminRuntime().catalogLists;
    expect(await lists.editions({}, { page: 1, pageSize: 25 })).toMatchObject({ total: 2, page: 1, pages: 1 });
    expect((await lists.editions({ q: "vs-sd" }, { page: 1, pageSize: 25 })).items.map((r) => r.id)).toEqual(["ed_sd_ht2027"]);
    expect((await lists.editions({ status: "closed" }, { page: 1, pageSize: 25 })).total).toBe(0);
    expect((await lists.universities({}, { page: 1, pageSize: 25 })).items.map((u) => [u.id, u.programmes])).toEqual([["uni_nordtest", 1], ["uni_vastra", 1]]);
  });
});

describe("admin navigation and pager helpers", () => {
  const HREFS = ["/admin/dashboard", "/admin/payments", "/admin/payments/providers", "/admin/system", "/admin/system/audit", "/admin/catalog"];
  it("marks the most specific nav entry for the current path", () => {
    expect(activeHref("/admin/payments", HREFS)).toBe("/admin/payments");
    expect(activeHref("/admin/payments/providers", HREFS)).toBe("/admin/payments/providers");
    expect(activeHref("/admin/system/audit", HREFS)).toBe("/admin/system/audit");
    expect(activeHref("/admin/catalog/editions/abc", HREFS)).toBe("/admin/catalog");
    expect(activeHref("/admin/catalogue-other", HREFS)).toBeNull();
    expect(activeHref("/admin", HREFS)).toBeNull();
  });
  it("pager links keep the filters, change only the page, and drop one-off messages", () => {
    const sp = { q: "data science", status: "open", page: "2", ok: "1", error: "x", empty: "", multi: ["a", "b"] };
    expect(hrefWith("/admin/catalog", sp, { page: 3 })).toBe("/admin/catalog?q=data+science&status=open&multi=a&page=3");
    expect(hrefWith("/admin/catalog", sp, { page: undefined, pageSize: 100 })).toBe("/admin/catalog?q=data+science&status=open&multi=a&pageSize=100");
    expect(hrefWith("/admin/catalog", { ok: "1" }, {})).toBe("/admin/catalog");
  });
});
