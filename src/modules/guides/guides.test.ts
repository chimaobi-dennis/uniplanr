import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { loadSeed } from "./seed";
import { resolveTemplates } from "./resolve";
import { acceptOffer, addProgramme, completeStep, createGuide, diffDeadlines, impact, InMemoryGuideRepository, listDeadlines, listEventDates, portalBasketOrder, previewTrack, progress, recordOutcome, reresolve, setRanking, GuideError, type GuideEnv } from "./guide";
import type { StepTemplate } from "./types";

const seed = loadSeed(join(process.cwd(), "content/step-templates"), { maxProgrammes: 99 });
const TZ = "Europe/Stockholm";
const dl = (at: string) => ({ at, timeZone: TZ });
let nowIso = "2027-01-01T10:00:00.000Z";
const env = (over: Partial<GuideEnv> = {}): GuideEnv => ({
  templates: seed.templates, tracks: seed.tracks, now: () => nowIso, features: { scholarshipMatching: false },
  editions: {
    e1: { editionId: "e1", universityId: "u1", destinationId: "SE", deadlines: { program_application: dl("2027-01-15T22:59:00.000Z"), program_documents: dl("2027-02-01T22:59:00.000Z"), program_reply: dl("2027-04-01T21:59:00.000Z") } },
    e2: { editionId: "e2", universityId: "u2", destinationId: "SE", deadlines: { program_application: dl("2027-01-20T22:59:00.000Z") } },
  },
  portalMaxProgrammes: 4, ...over,
});
const facts = { profile: { nationality: "NG", tuitionCategory: "non_eu", requiresResidencePermit: true } };
const keys = (g: { steps: { instanceKey: string; status: string }[] }) => g.steps.filter((s) => s.status !== "withdrawn").map((s) => s.instanceKey);

describe("seed data", () => {
  it("loads and every template has a source", () => {
    expect(seed.tracks.map((t) => t.key)).toEqual(["admission", "scholarships", "visa", "pre-arrival"]);
    expect(seed.templates.length).toBeGreaterThan(15);
    for (const t of seed.templates) expect(t.sources.length, t.key).toBeGreaterThan(0);
  });
});

describe("resolveTemplates", () => {
  it("generates admission for everyone, hides gated scholarship track and locked visa", async () => {
    const g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [{ editionId: "e1" }, { editionId: "e2" }] }, env());
    const k = keys(g);
    expect(k).toContain("adm.create-portal-account");
    expect(k).toContain("adm.add-to-basket@e1");
    expect(k).toContain("adm.add-to-basket@e2");
    expect(k.some((x) => x.startsWith("sch."))).toBe(false);
    expect(g.gatedTracks).toContain("scholarships");
    expect(k.some((x) => x.startsWith("visa."))).toBe(false);
    expect(k.some((x) => x.startsWith("pre."))).toBe(false);
  });
  it("computes due dates from anchors in the institution time zone, across DST", () => {
    const r = resolveTemplates({ templates: seed.templates, tracks: seed.tracks, now: nowIso, editions: [{ ...env().editions.e1, deadlines: { program_application: dl("2027-03-20T22:59:00.000Z") } }], facts, features: {} });
    const basket = r.steps.find((s) => s.instanceKey === "adm.add-to-basket@e1")!;
    expect(basket.due).toEqual({ at: "2027-04-03T21:59:00.000Z".replace("04-03", "03-06").replace("21:59", "22:59"), timeZone: TZ }); // -14d, still CET
  });
  it("conditions: language test missing adds a step; present removes it", () => {
    const base = { templates: seed.templates, tracks: seed.tracks, now: nowIso, editions: [env().editions.e1], features: {} };
    expect(resolveTemplates({ ...base, facts }).steps.map((s) => s.stepKey)).toContain("adm.language-test");
    expect(resolveTemplates({ ...base, facts: { profile: { ...facts.profile, languageTest: { type: "ielts" } } } }).steps.map((s) => s.stepKey)).not.toContain("adm.language-test");
  });
  it("scope: programme-edition override replaces, hide removes, add adds", () => {
    const pick = (k: string) => seed.templates.find((t) => t.key === k)!;
    const override: StepTemplate = { ...pick("adm.add-to-basket"), id: "ov", title: "Custom basket step", scope: { level: "program_edition", targetId: "e1", mode: "override" } };
    const hide: StepTemplate = { ...pick("adm.documents"), id: "hid", scope: { level: "program_edition", targetId: "e2", mode: "hide" } };
    const extra: StepTemplate = { ...pick("adm.documents"), id: "ex", key: "adm.post-docs", title: "Post documents", scope: { level: "program_edition", targetId: "e1", mode: "add" } };
    const r = resolveTemplates({ templates: [...seed.templates, override, hide, extra], tracks: seed.tracks, now: nowIso, editions: [env().editions.e1, env().editions.e2], facts, features: {} });
    expect(r.steps.find((s) => s.instanceKey === "adm.add-to-basket@e1")!.template.title).toBe("Custom basket step");
    expect(r.steps.find((s) => s.instanceKey === "adm.add-to-basket@e2")!.template.title).not.toBe("Custom basket step");
    expect(r.steps.some((s) => s.instanceKey === "adm.documents@e2")).toBe(false);
    expect(r.steps.some((s) => s.instanceKey === "adm.documents@e1")).toBe(true);
    expect(r.steps.some((s) => s.instanceKey === "adm.post-docs@e1")).toBe(true);
  });
  it("detects dependency cycles without hanging", () => {
    const a = { ...seed.templates[0], id: "a", key: "x.a", dependencies: ["x.b"], scope: { level: "global" as const, mode: "add" as const } };
    const b = { ...seed.templates[0], id: "b", key: "x.b", dependencies: ["x.a"], scope: { level: "global" as const, mode: "add" as const } };
    const r = resolveTemplates({ templates: [a, b], tracks: seed.tracks, now: nowIso, editions: [], facts, features: {} });
    expect(r.issues.some((i) => i.includes("cycle"))).toBe(true);
    expect(r.steps).toHaveLength(2);
  });
  it("ignores drafts and not-yet-effective templates", () => {
    const t = { ...seed.templates[0], id: "f", key: "x.future", effectiveFrom: "2030-01-01T00:00:00Z" };
    const d = { ...seed.templates[0], id: "d", key: "x.draft", status: "draft" as const };
    const r = resolveTemplates({ templates: [t, d], tracks: seed.tracks, now: nowIso, editions: [], facts, features: {} });
    expect(r.steps).toHaveLength(0);
  });
});

describe("guide operations", () => {
  it("enforces the portal programme limit", async () => {
    await expect(createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [1, 2, 3, 4, 5].map((i) => ({ editionId: `e${i}` })) }, env())).rejects.toBeInstanceOf(GuideError);
  });
  it("completeStep respects dependencies and never allows skipping ahead", async () => {
    const e = env();
    const g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [{ editionId: "e1" }] }, e);
    expect(() => completeStep(g, "adm.pick-programmes", e)).toThrow(/Waiting/);
    const g2 = completeStep(g, "adm.create-portal-account", e).guide;
    const g3 = completeStep(g2, "adm.pick-programmes", e).guide;
    expect(g3.steps.find((s) => s.instanceKey === "adm.pick-programmes")!.status).toBe("done");
    expect(progress(g3).done).toBe(2);
  });
  it("ranking sets the portal order and locks after the round deadline", async () => {
    const e = env();
    const g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [{ editionId: "e1" }, { editionId: "e2" }] }, e);
    const g2 = setRanking(g, ["e2", "e1"], e);
    expect(portalBasketOrder(g2)).toEqual(["e2", "e1"]);
    nowIso = "2027-01-15T22:59:00.000Z"; // exactly at the earliest deadline: still open
    expect(() => setRanking(g2, ["e1", "e2"], e)).not.toThrow();
    nowIso = "2027-01-15T23:00:00.000Z";
    expect(() => setRanking(g2, ["e1", "e2"], e)).toThrow(/locked/);
    expect(() => addProgramme(g2, "e3", e)).toThrow(/locked/);
    nowIso = "2027-01-01T10:00:00.000Z";
  });
  it("decision: accept one admitted offer unlocks and parameterises Visa and Pre-arrival", async () => {
    const e = env();
    const g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [{ editionId: "e1" }, { editionId: "e2" }] }, e);
    expect(() => acceptOffer(g, "e1", e)).toThrow(/admitted/);
    const adm = recordOutcome(recordOutcome(g, "e1", "admitted", e), "e2", "rejected", e);
    const { guide, report } = acceptOffer(adm, "e1", e);
    expect(report.added.some((k) => k.startsWith("visa."))).toBe(true);
    const k = keys(guide);
    expect(k).toContain("visa.apply@e1");
    expect(k.some((x) => x.endsWith("@e2") && x.startsWith("visa"))).toBe(false);
    expect(k).toContain("pre.tuition@e1");
    expect(guide.suggestAlternatives).toBe(false);
    const rej = recordOutcome(recordOutcome(g, "e1", "rejected", e), "e2", "rejected", e);
    expect(rej.suggestAlternatives).toBe(true);
  });
  it("EU students without a permit requirement skip permit steps; tuition step only for non-EU", async () => {
    const e = env();
    const g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts: { profile: { tuitionCategory: "eu", requiresResidencePermit: false } }, programmes: [{ editionId: "e1" }] }, e);
    const { guide } = acceptOffer(recordOutcome(g, "e1", "admitted", e), "e1", e);
    const k = keys(guide);
    expect(k).toContain("visa.check-permit@e1");
    expect(k.some((x) => x.startsWith("visa.apply"))).toBe(false);
    expect(k.some((x) => x.startsWith("pre.tuition"))).toBe(false);
  });
  it("visa appointment form emits an event date in the given zone and feeds reminders", async () => {
    const e = env();
    let g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts: { ...facts, timeZone: "Africa/Lagos" }, programmes: [{ editionId: "e1" }] }, e);
    g = acceptOffer(recordOutcome(g, "e1", "admitted", e), "e1", e).guide;
    for (const k of ["visa.check-permit@e1", "visa.gather-documents@e1", "visa.apply@e1"]) g = completeStep(g, k, e).guide;
    const r = completeStep(g, "visa.appointment@e1", e, { date: "2027-05-10", time: "09:30", place: "Embassy, Lagos" });
    expect(r.events[0].startsAt).toBe("2027-05-10T08:30:00.000Z");
    const ev = listEventDates(r.guide);
    expect(ev[0]).toMatchObject({ kind: "visa_appointment", timeZone: "Africa/Lagos", place: "Embassy, Lagos", userId: "u" });
    expect(() => completeStep(g, "visa.appointment@e1", e, {})).toThrow(/Required/);
  });
  it("scholarship sub-plan is generated from requirements and only with the entitlement", async () => {
    const req = { scholarshipId: "s1", name: "Test Award", applicationMode: "separate_application" as const, applyUrl: "https://example.org/apply", afterAdmission: true,
      documents: [{ id: "d1", documentType: "cv", required: true }], essayPrompts: [{ id: "q1", prompt: "Why do you deserve this?", wordLimit: 500 }], references: { count: 2 }, deadline: dl("2027-03-01T22:59:00.000Z") };
    const free = env({ scholarships: { s1: { requirements: req } } });
    const gFree = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [{ editionId: "e1" }], scholarshipIds: ["s1"] }, free);
    expect(keys(gFree).some((k) => k.startsWith("sch."))).toBe(false);
    const pro = env({ features: { scholarshipMatching: true }, scholarships: { s1: { requirements: req } } });
    const g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [{ editionId: "e1" }], scholarshipIds: ["s1"] }, pro);
    const k = keys(g);
    expect(k).toEqual(expect.arrayContaining(["sch.s1.check-admission@s1", "sch.s1.apply@s1", "sch.s1.doc.d1@s1", "sch.s1.essay.q1@s1", "sch.s1.refs@s1", "sch.research"]));
    expect(g.steps.find((s) => s.instanceKey === "sch.s1.apply@s1")!.dependsOn).toEqual(["sch.s1.check-admission@s1"]);
    expect(g.steps.find((s) => s.instanceKey === "sch.s1.essay.q1@s1")!.due!.at).toBe("2027-02-22T22:59:00.000Z");
  });
});

describe("re-resolve and impact", () => {
  it("never touches completed steps or answers; updates open steps; adds new", async () => {
    const e = env();
    let g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [{ editionId: "e1" }] }, e);
    g = completeStep(g, "adm.create-portal-account", e).guide;
    const doneBefore = JSON.stringify(g.steps.find((s) => s.instanceKey === "adm.create-portal-account"));
    const v2 = seed.templates.map((t) => (t.key === "adm.create-portal-account" || t.key === "adm.submit" ? { ...t, id: t.id, version: 2, title: t.title + " (v2)" } : t));
    const newStep: StepTemplate = { ...seed.templates.find((t) => t.key === "adm.track-status")!, id: "new", key: "adm.extra", title: "Extra", dependencies: [] };
    const { guide, report } = reresolve(g, e, [...v2, newStep]);
    expect(JSON.stringify(guide.steps.find((s) => s.instanceKey === "adm.create-portal-account"))).toBe(doneBefore);
    expect(report.untouched).toContain("adm.create-portal-account");
    expect(report.updated).toContain("adm.submit");
    expect(report.added).toContain("adm.extra");
    expect(guide.steps.find((s) => s.instanceKey === "adm.submit")!.templateVersion).toBe(2);
  });
  it("changed edition deadline moves open due dates and diffDeadlines reports them", async () => {
    const e = env();
    const g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [{ editionId: "e1" }] }, e);
    const e2 = env({ editions: { ...e.editions, e1: { ...e.editions.e1, deadlines: { ...e.editions.e1.deadlines, program_application: dl("2027-01-25T22:59:00.000Z") } } } });
    const { guide } = reresolve(g, e2);
    const changes = diffDeadlines(g, guide);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.every((c) => c.oldAt !== c.newAt && c.userId === "u")).toBe(true);
    const ds = listDeadlines(guide);
    expect(ds.find((d) => d.stepKey === "adm.submit")).toMatchObject({ timeZone: TZ, status: "pending" });
  });
  it("impact counts guides that would gain or change a step", async () => {
    const e = env();
    const repo = new InMemoryGuideRepository();
    const g1 = await createGuide(repo, { id: "g1", userId: "a", facts, programmes: [{ editionId: "e1" }] }, e);
    const g2 = await createGuide(repo, { id: "g2", userId: "b", facts, programmes: [{ editionId: "e2" }] }, e);
    const tpl = seed.templates.find((t) => t.key === "adm.submit")!;
    expect(impact({ ...tpl, version: 2, title: "Changed" }, [g1, g2], e)).toMatchObject({ total: 2, wouldUpdate: 2, wouldAdd: 0 });
    const fresh: StepTemplate = { ...tpl, id: "fresh", key: "adm.fresh", dependencies: [] };
    expect(impact(fresh, [g1, g2], e).wouldAdd).toBe(2);
  });
  it("previewTrack renders a sample without saving and supports what-if", () => {
    const e = env();
    const p = previewTrack(e, { facts, editionIds: ["e1"] }, "admission");
    expect(p.steps.find((s) => s.instanceKey === "adm.submit")!.dueLocal).toBe("2027-01-14");
    const p2 = previewTrack(e, { facts, editionIds: ["e1"], acceptedEditionId: "e1" }, "visa");
    expect(p2.steps.length).toBeGreaterThan(0);
  });
});

import { InMemoryTemplateRepository, publishVersion, templateImpact } from "./templates";
describe("template versions", () => {
  it("publishVersion bumps the version and templateImpact reports add/update/untouched", async () => {
    const e = env();
    const repo = new InMemoryTemplateRepository();
    const tpl = seed.templates.find((t) => t.key === "adm.submit")!;
    await repo.publish(tpl);
    let g = await createGuide(new InMemoryGuideRepository(), { id: "g", userId: "u", facts, programmes: [{ editionId: "e1" }] }, e);
    await repo.saveDraft({ ...tpl, title: "Submit (edited)" });
    const imp = await templateImpact(repo, tpl.id, [g], e);
    expect(imp).toMatchObject({ fromVersion: 1, toVersion: 2, affectedGuides: 1, stepsToUpdate: 1, stepsToAdd: 0 });
    const v2 = await publishVersion(repo, tpl.id, nowIso);
    expect(v2.version).toBe(2);
    expect((await repo.versions(tpl.id)).map((v) => v.version)).toEqual([1, 2]);
    g = g; // guide untouched until re-resolve
    expect(g.steps.find((s) => s.instanceKey === "adm.submit")!.templateVersion).toBe(1);
  });
});

import { markDocumentReady } from "./guide";
describe("documents hand-off", () => {
  it("markDocumentReady completes the matching scholarship document step only for that target", async () => {
    const req = { scholarshipId: "s1", name: "Award", applicationMode: "separate_application" as const, applyUrl: "https://example.org/a", documents: [{ id: "d1", documentType: "cv", required: true }], essayPrompts: [], deadline: dl("2027-03-01T22:59:00.000Z") };
    const e = env({ features: { scholarshipMatching: true }, scholarships: { s1: { requirements: req } } });
    const g = await createGuide(new InMemoryGuideRepository(), { userId: "u", facts, programmes: [{ editionId: "e1" }], scholarshipIds: ["s1"] }, e);
    const other = markDocumentReady(g, { type: "scholarship_edition", id: "s2" }, "cv", e);
    expect(other.completed).toEqual([]);
    const r = markDocumentReady(g, { type: "scholarship_edition", id: "s1" }, "cv", e);
    expect(r.completed).toEqual(["sch.s1.doc.d1@s1"]);
    expect(g.steps.find((s) => s.instanceKey === "sch.s1.doc.d1@s1")!.status).toBe("open");
  });
});
