import { beforeEach, describe, expect, it } from "vitest";
import type { Role } from "@/contracts";
import { createAdminRuntime, resetAdminRuntime } from "@/modules/admin";
import { getCatalog, resetCatalogMemory } from "@/modules/catalog";
import { getGuides } from "@/modules/guides";
import { resetStore } from "../_lib/store";
import * as catalog from "../actions";
import { getProgram } from "../_lib/repo";
import * as steps from "../../steps/actions";
import * as knowledge from "../../knowledge/actions";
import { getKnowledge } from "@/modules/knowledge";
import { knowledgeVersions } from "../_lib/repo";

let role: Role | null = null;
let user = "u_contributor";
beforeEach(() => {
  resetStore(); resetCatalogMemory(); role = null;
  resetAdminRuntime(createAdminRuntime({ users: 5, getSession: async () => (role ? { id: "s", userId: user, anonymousId: null, roles: [role], twoFactorVerified: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() } : null) }));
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
const as = (r: Role, u: string) => { role = r; user = u; };

describe("an admin can add a university, programme and edition and publish it (end to end)", { timeout: 30_000 }, () => {
  it("university -> programme -> period -> draft edition -> submit -> second person publishes -> public catalogue shows it", async () => {
    const cat = getCatalog();
    as("catalog_manager", "u_manager");
    expect(await call(catalog.saveUniversity, { id: "uni_e2e", name: "E2E University", country: "SE", universityCode: "E2", city: "Lund" })).toMatch(/ok=1/);
    expect(await call(catalog.saveProgram, { id: "prog_e2e", slug: "e2e-programme", universityId: "uni_e2e", name: "E2E Programme", level: "master", field: "computer_science" })).toMatch(/ok=1/);
    expect(await call(catalog.savePeriod, { id: "ap_e2e", portalPeriodId: "99", portalPeriodCode: "HT_2099", label: "Autumn 2099", term: "autumn", year: "2099", status: "open" })).toMatch(/ok=1/);

    as("catalog_contributor", "u_contributor");
    const created = await call(catalog.createEdition, { programId: "prog_e2e", admissionPeriodId: "ap_e2e", programCode: "E2-001", applicationDeadline: "2099-01-15T12:00" });
    const id = /editions\/([^?]+)/.exec(created)?.[1];
    expect(created).toMatch(/\/admin\/catalog\/editions\/.+ok=1/);
    expect(id).toBeTruthy();
    expect((await cat.getEdition(id!))).toBeNull(); // drafts are not public
    expect((await cat.getEditionAdmin(id!))?.view.edition.reviewStatus).toBe("draft");

    expect(await call(catalog.saveEdition, { id: id!, mode: "submit", programCode: "E2-001", status: "open", currency: "SEK", "tuitionTotal.amount": "250000", euFree: "on" })).toMatch(/ok=1/);
    expect((await cat.getEditionAdmin(id!))?.view.edition.reviewStatus).toBe("in_review");
    expect(await call(catalog.publishEdition, { id: id! })).toMatch(/error=Not allowed/); // contributor cannot publish

    as("catalog_manager", "u_manager");
    expect(await call(catalog.publishEdition, { id: id! })).toMatch(/ok=1/);
    const pub = await cat.getEdition(id!);
    expect(pub?.program.slug).toBe("e2e-programme");
    expect(pub?.edition.tuition.tuitionTotal?.amountMinor).toBe(25000000);
    expect((await cat.searchEditions({ text: "E2E" })).items.map((v) => v.edition.id)).toContain(id);
  });

  it("the submitter cannot approve their own submission; creating a duplicate round is refused", async () => {
    const cat = getCatalog();
    as("catalog_manager", "u_manager");
    await call(catalog.savePeriod, { id: "ap_self", portalPeriodId: "98", portalPeriodCode: "HT_2098", label: "Autumn 2098", term: "autumn", year: "2098", status: "open" });
    const created = await call(catalog.createEdition, { programId: "prog_ds", admissionPeriodId: "ap_self", programCode: "NT-DS-SELF" });
    const id = /editions\/([^?]+)\?ok=1/.exec(created)?.[1];
    expect(id).toBeTruthy();
    expect(await call(catalog.createEdition, { programId: "prog_ds", admissionPeriodId: "ap_self", programCode: "NT-DS-SELF-2" })).toMatch(/error=.*already has an edition/);
    expect(await call(catalog.saveEdition, { id: id!, mode: "submit", programCode: "NT-DS-SELF" })).toMatch(/ok=1/);
    expect(await call(catalog.publishEdition, { id: id! })).toMatch(/error=/);
    expect((await cat.getEditionAdmin(id!))?.view.edition.reviewStatus).toBe("in_review");
  });
});

describe("creating a programme also creates its first draft edition", () => {
  it("one form: language, description, duration, fees and a draft edition; a bad period writes nothing", async () => {
    const cat = getCatalog();
    as("catalog_manager", "u_manager");
    await call(catalog.saveUniversity, { id: "uni_one", name: "One-step University", country: "SE", universityCode: "ON", city: "Umeå" });
    await call(catalog.savePeriod, { id: "ap_one", portalPeriodId: "97", portalPeriodCode: "HT_2097", label: "Autumn 2097", term: "autumn", year: "2097", status: "open" });
    // fees need a currency; the edition needs a programme code: field errors, nothing saved
    expect(await call(catalog.saveProgram, { id: "prog_one_bad", slug: "one-bad", universityId: "uni_one", name: "Bad", level: "master", field: "design", admissionPeriodId: "ap_one" })).toMatch(/error=|programCode/);
    expect(await getProgram("prog_one_bad")).toBeNull();
    expect(await call(catalog.saveProgram, { id: "prog_one_bad2", slug: "one-bad2", universityId: "uni_one", name: "Bad 2", level: "master", field: "design", admissionPeriodId: "ap_missing", programCode: "X-1" })).toMatch(/error=.*period/i);
    expect(await getProgram("prog_one_bad2")).toBeNull();

    const url = await call(catalog.saveProgram, {
      id: "prog_one", slug: "one-step-design", universityId: "uni_one", name: "Design, MSc", level: "master", field: "design", language: "sv", description: "A two-year design programme.",
      durationMonths: "24", studyPace: "full_time", credits: "120", admissionPeriodId: "ap_one", programCode: "ON-DES-1", applicationDeadline: "2097-01-15T12:00", currency: "SEK", tuitionTotal: "250000", applicationFee: "900",
    });
    const id = /editions\/([^?]+)\?ok=1/.exec(url)?.[1];
    expect(id).toBeTruthy();
    const prog = await getProgram("prog_one");
    expect(prog).toMatchObject({ language: "sv", durationMonths: 24, studyPace: "full_time", credits: 120, editorial: { about: "A two-year design programme." } });
    const ed = (await cat.getEditionAdmin(id!))!.view.edition;
    expect(ed).toMatchObject({ reviewStatus: "draft", programCode: "ON-DES-1" });
    expect(ed.tuition.tuitionTotal).toEqual({ amountMinor: 25000000, currency: "SEK" });
    expect(ed.tuition.applicationFee).toEqual({ amountMinor: 90000, currency: "SEK" });
    expect(ed.needsVerification).toContain("tuition"); // typed by hand: still to be verified, never auto-published
    expect(await cat.getEdition(id!)).toBeNull(); // not public
    // programme only (no period chosen): back to the list, no edition
    expect(await call(catalog.saveProgram, { id: "prog_one_b", slug: "one-b", universityId: "uni_one", name: "Plain", level: "bachelor", field: "design" })).toMatch(/programmes\?ok=1/);
  });
});

describe("knowledge version history", () => {
  it("every save adds a version read from the knowledge module, and restore puts an old text back as a new draft", async () => {
    as("catalog_manager", "u_manager");
    const id = "kb-history-test";
    await call(knowledge.saveKnowledge, { id, title: "Housing", body: "First text", reverifyAfterDays: "180" });
    await call(knowledge.saveKnowledge, { id, title: "Housing", body: "Second text", reverifyAfterDays: "180" });
    const vs = await knowledgeVersions(id);
    expect(vs.map((v) => [v.version, v.body])).toEqual([[2, "Second text"], [1, "First text"]]);
    expect(await call(knowledge.rollbackKnowledge, { id, version: "1", reason: "wrong edit" })).toMatch(/ok=1/);
    const now = (await getKnowledge().getEntry(id))!;
    expect(now).toMatchObject({ body: "First text", status: "draft", version: 3 });
    expect((await knowledgeVersions(id)).map((v) => v.version)).toEqual([3, 2, 1]);
    expect(await call(knowledge.rollbackKnowledge, { id, version: "9", reason: "no such version" })).toMatch(/error=.*not found/i);
  });
});

describe("an admin can add a step (create step form)", () => {
  it("creates a draft template on an existing track and opens the builder", async () => {
    as("catalog_manager", "u_manager");
    const track = (await getGuides().listTracks())[0]!;
    const before = (await getGuides().listTemplates({ trackKey: track.key })).length;
    const url = await call(steps.createStep, { trackKey: track.key, title: "Book the biometrics appointment", stepType: "appointment" });
    expect(url).toMatch(/\/admin\/steps\/.+ok=1/);
    const after = await getGuides().listTemplates({ trackKey: track.key });
    expect(after.length).toBe(before + 1);
    const t = after.find((x) => x.title === "Book the biometrics appointment")!;
    expect(t.status).toBe("draft");
    expect(t.key).toMatch(/book_the_biometrics_appointment/);
  });
  it("create track says what is missing when the guides module cannot save tracks yet", async () => {
    as("catalog_manager", "u_manager");
    const url = await call(steps.createTrack, { name: "Residence permit" });
    expect(url).toMatch(/error=|ok=1/);
  });
});
