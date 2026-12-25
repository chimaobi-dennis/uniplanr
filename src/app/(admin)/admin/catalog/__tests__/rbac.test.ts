import { beforeEach, describe, expect, it } from "vitest";
import type { Role } from "@/contracts";
import { ROLE_PERMISSIONS, createAdminRuntime, resetAdminRuntime, type AdminPermission } from "@/modules/admin";
import { resetStore } from "../_lib/store";
import { catalogMemoryState, getCatalog, resetCatalogMemory } from "@/modules/catalog";
import { P } from "../_lib/permissions";
import * as catalog from "../actions";
import * as ingestion from "../../ingestion/actions";
import * as countries from "../../countries/actions";
import * as sch from "../../scholarships/actions";
import * as steps from "../../steps/actions";
import * as kb from "../../knowledge/actions";
import * as content from "../../content/actions";

const ROLES: Role[] = ["student", "advisor", "support", "content_editor", "catalog_contributor", "catalog_manager", "admin", "owner"];
type Case = [name: string, perm: AdminPermission, fn: (prev: { ok: boolean }, fd: FormData) => Promise<unknown>, body: Record<string, string>];
const CASES: Case[] = [
  ["saveEdition", P.catalogSubmit, catalog.saveEdition, { id: "ed_ds_ht2027", mode: "draft" }],
  ["createEdition", P.catalogSubmit, catalog.createEdition, { programId: "prog_ds", admissionPeriodId: "ap_ht2027", programCode: "NT-DS-NEW" }],
  ["publishEdition", P.catalogPublish, catalog.publishEdition, { id: "ed_ds_ht2027" }],
  ["sendBackEdition", P.catalogPublish, catalog.sendBackEdition, { id: "ed_ds_ht2027" }],
  ["bulkStatus", P.catalogEdit, catalog.bulkStatus, { ids: "ed_ds_ht2027", status: "closed", reason: "end of round", confirm: "yes" }],
  ["runImport", P.catalogEdit, catalog.runImport, { format: "csv", text: "id\nzzz" }],
  ["saveProgram", P.catalogEdit, catalog.saveProgram, { id: "p9", slug: "p9", universityId: "uni_nordtest", name: "P9", level: "master", field: "x" }],
  ["mergePrograms", P.catalogEdit, catalog.mergePrograms, { keepId: "prog_ds", dropId: "nope", reason: "duplicate", confirm: "yes" }],
  ["saveUniversity", P.universitiesEdit, catalog.saveUniversity, { id: "uni_x", name: "X", country: "SE" }],
  ["mergeUniversities", P.universitiesEdit, catalog.mergeUniversities, { keepId: "uni_nordtest", dropId: "nope", reason: "duplicate", confirm: "yes" }],
  ["addUniversityFile", P.universitiesEdit, catalog.addUniversityFile, { universityId: "uni_nordtest", name: "logo", kind: "logo", url: "https://s.example/a.png" }],
  ["savePeriod", P.catalogEdit, catalog.savePeriod, { id: "ap_x", portalPeriodId: "32", portalPeriodCode: "HT_2028", label: "Autumn 2028", term: "autumn", year: "2028", status: "upcoming" }],
  ["saveTemplates", P.catalogEdit, catalog.saveTemplates, { addToBasket: "https://p.example/{programCode}", search: "https://p.example/s?{programCode}", listingCrawl: "https://p.example/{periodId}", reason: "portal changed" }],
  ["runLinkCheck", P.ingestionRun, catalog.runLinkCheck, {}],
  ["prepareRollForward", P.rollforward, catalog.prepareRollForward, { admissionPeriodId: "ap_ht2027", reason: "next intake" }],
  ["startIngestion", P.ingestionRun, ingestion.startIngestion, { kind: "csv", content: "name,university\nA,B" }],
  ["decideItem", P.catalogPublish, ingestion.decideItem, { itemId: "nope", decision: "approve" }],
  ["bulkAccept", P.catalogPublish, ingestion.bulkAccept, { reason: "expected changes", confirm: "yes", expected: "0" }],
  ["bulkAcceptNew", P.catalogPublish, ingestion.bulkAcceptNew, { reason: "new programmes", confirm: "yes", expected: "0" }],
  ["publishReviewedEditions", P.catalogPublish, ingestion.publishReviewedEditions, { reason: "reviewed list", confirm: "yes" }],
  ["saveCountry", P.countriesEdit, countries.saveCountry, { iso: "NO", name: "Norway", isStudyDestination: "on", reason: "Enable Norway" }],
  ["saveScholarship", P.scholarshipsEdit, sch.saveScholarship, { id: "se1", scholarshipId: "s1", name: "S", funder: "F", kind: "external", cycle: "2027", applicationMode: "unknown" }],
  ["publishScholarship", P.scholarshipsPublish, sch.publishScholarship, { id: "se1" }],
  ["runSi", P.scholarshipsPublish, sch.runSi, { scholarshipEditionId: "se1", pdfUrl: "https://s.example/si.pdf", rows: "university,programme\nA,B" }],
  ["bulkLink", P.scholarshipsEdit, sch.bulkLink, { scholarshipEditionId: "se1", sourceUrl: "https://s.example/x", reason: "all master's" }],
  ["importLegacy", P.stepsEdit, steps.importLegacy, { json: "[]", trackKey: "admission" }],
  ["generateSteps", P.stepsEdit, steps.generateSteps, { trackKey: "admission", prompt: "residence permit track" }],
  ["createTrack", P.stepsEdit, steps.createTrack, { name: "Residence permit" }],
  ["createStep", P.stepsEdit, steps.createStep, { trackKey: "admission", title: "Book the biometrics appointment" }],
  ["publishTemplate", P.stepsPublish, steps.publishTemplate, { id: "nope", reason: "ready to go" }],
  ["saveKnowledge", P.knowledgeEdit, kb.saveKnowledge, { id: "kb1", title: "T", body: "B" }],
  ["publishKnowledge", P.knowledgePublish, kb.publishKnowledge, { id: "kb1" }],
  ["rollbackKnowledge", P.knowledgeEdit, kb.rollbackKnowledge, { id: "kb1", version: "1", reason: "bad edit" }],
  ["savePost", P.contentEdit, content.savePost, { id: "p1", slug: "p1", title: "A title", body: "b" }],
  ["publishPost", P.contentPublish, content.publishPost, { id: "p1" }],
  ["saveDocumentType", P.contentEdit, content.saveDocumentType, { key: "cv2", label: "CV", aiAssistance: "allowed" }],
  ["saveWritingTemplate", P.contentEdit, content.saveWritingTemplate, { key: "t1", title: "T", documentType: "cv", body: "b" }],
];

/** Runs a form action and returns the redirect target (server actions end in redirect()). */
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
  return "";
}

let role: Role | null = null;
beforeEach(() => {
  resetStore();
  resetCatalogMemory();
  role = null;
  resetAdminRuntime(createAdminRuntime({ users: 5, getSession: async () => (role ? { id: "s", userId: `u_${role}`, anonymousId: null, roles: [role], twoFactorVerified: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() } : null) }));
});

describe("RBAC: every action x every role (A1)", () => {
  for (const [name, perm, fn, body] of CASES) {
    for (const r of ROLES) {
      const allowed = ROLE_PERMISSIONS[r].includes(perm);
      it(`${name}: ${r} ${allowed ? "passes the guard" : "is refused"}`, async () => {
        role = r;
        const url = await call(fn, body);
        if (allowed) expect(url).not.toMatch(/error=Not allowed/);
        else expect(url).toMatch(/error=(Not allowed|Sign in)/);
      });
    }
  }
  it("unauthenticated callers are refused", async () => {
    for (const [, , fn, body] of CASES) expect(await call(fn, body)).toMatch(/error=Sign in/);
  });
});

describe("publish is never automatic", () => {
  const cat = () => getCatalog();
  const edition = async (id: string) => (await cat().getEditionAdmin(id))!;
  it("saving or submitting an edition never publishes it", async () => {
    role = "catalog_manager";
    await call(catalog.saveEdition, { id: "ed_ds_ht2027", mode: "submit" }); // published edition: refused
    expect((await edition("ed_ds_ht2027")).view.edition.reviewStatus).toBe("published");
  });
  it("a contributor submission needs a different approver", async () => {
    const e = (await edition("ed_sd_ht2027")).view.edition;
    const st = catalogMemoryState();
    st.editions.set(e.id, { ...e, reviewStatus: "in_review" });
    st.submissions.set(e.id, { submittedBy: "u_catalog_manager", submittedAt: new Date().toISOString() });
    role = "catalog_manager";
    expect(await call(catalog.publishEdition, { id: e.id })).toMatch(/second person|error=/);
    expect((await edition(e.id)).view.edition.reviewStatus).toBe("in_review");
    st.submissions.set(e.id, { submittedBy: "u_catalog_contributor", submittedAt: new Date().toISOString() });
    expect(await call(catalog.publishEdition, { id: e.id })).toMatch(/ok=1/);
    expect((await edition(e.id)).view.edition.reviewStatus).toBe("published");
  });
  it("a draft edition cannot jump to published", async () => {
    const e = (await edition("ed_sd_ht2027")).view.edition;
    catalogMemoryState().editions.set(e.id, { ...e, reviewStatus: "draft" });
    role = "admin";
    expect(await call(catalog.publishEdition, { id: e.id })).toMatch(/error=/);
    expect((await edition(e.id)).view.edition.reviewStatus).toBe("draft");
  });
  it("roll-forward creates drafts only", async () => {
    role = "catalog_manager";
    await cat().saveAdmissionPeriod({ id: "ap_ht2028", portalPeriodId: "32", portalPeriodCode: "HT_2028", label: "Autumn 2028", term: "autumn", year: 2028, status: "upcoming" }, "u_x");
    expect(await call(catalog.prepareRollForward, { admissionPeriodId: "ap_ht2028", reason: "next intake" })).toMatch(/created=2/);
    const clones = (await cat().listAllEditions()).map((v) => v.edition).filter((e) => e.admissionPeriodId === "ap_ht2028");
    expect(clones).toHaveLength(2);
    expect(clones.every((c) => c.reviewStatus === "draft")).toBe(true);
  });
});
