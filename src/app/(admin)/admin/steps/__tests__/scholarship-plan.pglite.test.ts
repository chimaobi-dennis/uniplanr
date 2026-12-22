import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ScholarshipEditionSchema, ScholarshipSchema, StepTemplateSchema } from "@/contracts";
/* Integration test across catalog + guides on one PGlite database: it needs the Prisma repository and the PGlite harness, which are internals by design. */
/* eslint-disable no-restricted-imports */
import { createCatalogPrisma } from "@/modules/catalog/prisma";
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { createGuidesReal, sqlFromPrisma } from "@/modules/guides";
import { planGaps, previewScholarshipPlan } from "../_lib/scholarship-plan";
import { mapForScope } from "../_lib/scope";

const U = "00000000-0000-4000-8000-000000000001";
const PROFILE = "00000000-0000-4000-8000-000000000002";
const SCH = "00000000-0000-4000-8000-0000000000a1";
const SCH_ED = "00000000-0000-4000-8000-0000000000a2";
const scholarship = ScholarshipSchema.parse({ id: SCH, slug: "nordic-award", name: "Nordic Award", funder: "Nordic Fund", kind: "external" });
const edition = ScholarshipEditionSchema.parse({
  id: SCH_ED, scholarshipId: SCH, cycle: 2027, reviewStatus: "in_review", sources: [{ url: "https://example.org/nordic", quote: "Apply by 1 March" }],
  requirements: {
    applicationMode: "separate_application", applyUrl: "https://example.org/apply",
    documents: [{ type: "cv", required: true }, { type: "motivation_letter", required: true, wordLimit: 500 }],
    essayPrompts: [{ id: "e1", prompt: "Why this programme?", wordLimit: 300 }], references: { count: 2 },
    deadlines: { submission: { at: "2027-03-01T22:59:00.000Z", timeZone: "Europe/Stockholm" }, relationToAdmission: "fixed_date" },
  },
});

let api: ReturnType<typeof createGuidesReal>;
let db: Awaited<ReturnType<typeof startTestDb>>;
const noEvents = { async emitPublished() {}, async emitChanged() {}, async emitScholarshipExpired() {} };

beforeAll(async () => {
  db = await startTestDb();
  const sql = sqlFromPrisma(db.client);
  await sql.exec(`INSERT INTO app_user (id,email,updated_at) VALUES ($1::uuid,'student@example.test',now())`, [U]);
  await sql.exec(`INSERT INTO student_profile (id,user_id,version,data) VALUES ($1::uuid,$2::uuid,1,$3::jsonb)`, [PROFILE, U, JSON.stringify({ personal: { nationality: "NG", timeZone: "Africa/Lagos" }, academic: { languageTests: [] } })]);
  // admin path on the real Prisma catalogue: staff saves the extracted record, a manager publishes it
  const catalog = createCatalogPrisma(db.client as never, { events: noEvents, now: () => new Date("2027-01-10T10:00:00Z") });
  await catalog.saveScholarship(scholarship, edition, "00000000-0000-4000-8000-0000000000b1");
  await catalog.publishScholarshipEdition(SCH_ED, "00000000-0000-4000-8000-0000000000b2");
  api = createGuidesReal({
    sql, now: () => new Date("2027-01-10T10:00:00Z"),
    catalog: { getEdition: async () => null, getScholarshipEdition: (id: string) => catalog.getScholarshipEdition(id) } as never,
    billing: { getEntitlements: async () => ({ features: { scholarshipMatching: true } as never }) },
  });
}, 60000);
afterAll(async () => { await db?.stop(); });

const profile = { id: PROFILE, userId: U, anonymousId: null, version: 1, personal: { nationality: "NG", timeZone: "Africa/Lagos" }, academic: { coursework: [], languageTests: [] }, preferences: { desiredDegreeType: "master", interestKeywords: [], desiredFields: [], studyEnvironments: [] }, updatedAt: "2027-01-10T10:00:00Z" };

describe("scholarship plan: sub-plan + scoped template override in the student's plan (PGlite)", () => {
  it("flags gaps that would give an empty or wrong plan", () => {
    expect(planGaps(edition)).toEqual([]);
    const bare = ScholarshipEditionSchema.parse({ id: SCH_ED, scholarshipId: SCH, cycle: 2027, reviewStatus: "in_review", requirements: { applicationMode: "separate_application", deadlines: { relationToAdmission: "unknown" } } });
    expect(planGaps(bare).map((g) => g.code).sort()).toEqual(["no_apply_link", "no_deadline", "no_documents", "no_source"]);
  });

  it("student plan has the generated sub-plan, a global template, and a scholarship-scoped override", async () => {
    await api.ready;
    const mk = (key: string, scope: Record<string, unknown>, title: string) => StepTemplateSchema.parse({ id: `t:${key}:${scope.level}`, key, trackKey: "scholarships", stepType: "information", title, blocks: [], version: 1, status: "draft", order: 50, repeat: "per_scholarship", sources: [], scope });
    const global = await api.saveDraft(mk("sch.common.proofread", { level: "global", mode: "add" }, "Proofread everything with an advisor"), "admin");
    await api.publishVersion(global.id, { addToExistingPlans: false }, "admin");
    const base = mk(`sch.${SCH_ED}.apply`, { level: "scholarship", targetId: SCH_ED, mode: "override" }, "Apply for Nordic Award (admissions office checks first)");
    const ov = await api.saveDraft({ ...base, version: 2 }, "admin");
    await api.publishVersion(ov.id, { addToExistingPlans: false }, "admin");
    await api.publishVersion(ov.id, { addToExistingPlans: false }, "admin"); // second publish -> v2 beats the generated v1 at equal specificity

    const guide = await api.createGuide(profile as never, [], { scholarshipEditionIds: [SCH_ED] });
    const keys = guide.steps.map((s) => s.templateKey);
    expect(keys).toContain(`sch.${SCH_ED}.doc.cv-1`);
    expect(keys.some((k) => k.startsWith(`sch.${SCH_ED}.essay.`))).toBe(true);
    expect(keys).toContain(`sch.${SCH_ED}.refs`);
    expect(keys).toContain("sch.common.proofread");
    const apply = guide.steps.find((s) => s.templateKey === `sch.${SCH_ED}.apply`)!;
    expect(apply.title).toBe("Apply for Nordic Award (admissions office checks first)");
    const cv = guide.steps.find((s) => s.templateKey === `sch.${SCH_ED}.doc.cv-1`)!;
    expect(cv.due?.at.slice(0, 10)).toBe("2027-02-22"); // its own deadline minus 7 days
    expect(apply.title).not.toBe("Apply for Nordic Award"); // the scoped override replaced the generated step
  });

  it("admin preview uses the real resolver and tags generated vs template steps", async () => {
    const t = (await api.listTemplates({ trackKey: "scholarships" }));
    const tracks = await api.listTracks();
    const p = previewScholarshipPlan({ scholarship, edition, templates: t, tracks, now: "2027-01-10T10:00:00Z" });
    const bySource = (s: string) => p.rows.filter((r) => r.source === s).map((r) => r.step.stepKey);
    expect(bySource("generated")).toContain(`sch.${SCH_ED}.refs`);
    expect(bySource("template")).toContain("sch.common.proofread");
    expect(p.rows.find((r) => r.step.stepKey === `sch.${SCH_ED}.apply`)?.source).toBe("template");
    expect(p.gaps).toEqual([]);
  });

  it("scope map shows the scholarship override as 'overridden' over the generated/global base", async () => {
    const t = await api.listTemplates({ trackKey: "scholarships" });
    const rows = mapForScope(t, "scholarships", { level: "scholarship", targetId: SCH_ED });
    expect(rows.find((r) => r.key === "sch.common.proofread")?.origin).toBe("inherited");
    expect(rows.find((r) => r.key === `sch.${SCH_ED}.apply`)?.origin).toBe("overridden");
  });
});
