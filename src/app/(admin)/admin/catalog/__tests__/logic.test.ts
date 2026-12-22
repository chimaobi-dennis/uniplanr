import { describe, expect, it } from "vitest";
import { fixtureEditions, fixturePrograms, fixtureUniversities } from "@/modules/catalog";
import type { ReviewItem } from "@/contracts";
import { dryRunImport, parseCsv, toCsv } from "../_lib/import";
import { assertCheckerIsNotMaker, assertReviewTransition } from "../_lib/lifecycle";
import { classifyDiff, cloneForNextIntake, previewCost, selectBulkAccept } from "../_lib/rollforward";
import { buildSiLinks, diffSiLists, findDuplicateSchemes, matchSiRows, publishProblems } from "../_lib/scholarships";
import { asDraftFromAi, findDependencyCycle, legacyStepToTemplate, moveBlock, stripLegacy, validateTemplate } from "../_lib/steps";
import { stalenessBoard } from "../_lib/staleness";
import { parseRequirementsForm } from "../_lib/requirements-form";

const editions = new Map(fixtureEditions.map((e) => [e.id, e]));
const programs = new Map(fixturePrograms.map((p) => [p.id, p]));
const unis = new Map(fixtureUniversities.map((u) => [u.id, u]));

describe("import dry run", () => {
  it("parses quoted CSV", () => expect(parseCsv('id,a\n"x,1","he said ""hi"""\n')).toEqual([{ id: "x,1", a: 'he said "hi"' }]));
  it("validates and never creates or publishes", () => {
    const r = dryRunImport("csv", "id,programCode,deadlines.application.at\ned_ds_ht2027,NT-DS-28,2028-01-15T23:59:00+01:00\nnope,X,2028-01-15T23:59:00+01:00", editions);
    expect(r.valid).toBe(1); expect(r.invalid).toBe(1);
    expect(r.rows[0].edition?.reviewStatus).toBe("draft");
    expect(r.rows[1].errors[0]).toMatch(/Unknown edition/);
  });
  it("rejects schema-invalid values and forbidden columns", () => {
    expect(dryRunImport("csv", "id,deadlines.application.at\ned_ds_ht2027,not-a-date", editions).invalid).toBe(1);
    expect(dryRunImport("json", JSON.stringify([{ id: "ed_ds_ht2027", reviewStatus: "published" }]), editions).rows[0].errors[0]).toMatch(/cannot be changed/);
  });
  it("exports CSV", () => expect(toCsv([{ a: 1, b: { c: "x,y" } }], ["a", "b.c"])).toBe('a,b.c\n1,"x,y"'));
});

describe("lifecycle and maker-checker", () => {
  it("only allowed transitions", () => {
    expect(() => assertReviewTransition("draft", "published")).toThrow();
    expect(() => assertReviewTransition("in_review", "published")).not.toThrow();
  });
  it("submitter cannot approve own submission", () => {
    expect(() => assertCheckerIsNotMaker("u1", { userId: "u1", roles: ["catalog_manager"] })).toThrow();
    expect(() => assertCheckerIsNotMaker("u1", { userId: "u2", roles: ["catalog_manager"] })).not.toThrow();
  });
});

describe("roll-forward", () => {
  it("clones to drafts flagged needs-verification, nothing overwritten", () => {
    let n = 0;
    const out = cloneForNextIntake(fixtureEditions, { admissionPeriodId: "ap_ht2028", academicYear: 2028, intakeTerm: "autumn", periodCode: "HT_2028", periodId: "32" }, () => `new${++n}`);
    expect(out).toHaveLength(2);
    for (const e of out) { expect(e.reviewStatus).toBe("draft"); expect(e.status).toBe("expected"); expect(e.needsVerification).toContain("deadlines"); expect(e.portal.periodCode).toBe("HT_2028"); }
    expect(fixtureEditions[0].reviewStatus).toBe("published");
  });
  const item = (over: Partial<ReviewItem>): ReviewItem => ({ id: "r", jobId: "j", kind: "edition_diff", subject: { type: "program_edition", label: "x" }, proposed: {}, diffs: [], evidence: [], anomalies: [], status: "pending", ...over });
  it("bulk accept takes expected-only rows and refuses anything with an anomaly", () => {
    const expected = item({ id: "a", diffs: [classifyDiff("programCode", "A-27", "A-28"), classifyDiff("deadlines.application.at", "2027-01-15T23:59:00Z", "2028-01-15T23:59:00Z")] });
    const fee = item({ id: "b", diffs: [classifyDiff("tuition.total", 100, 140)], anomalies: ["fee_change_over_25pct"] });
    const flagged = item({ id: "c", diffs: [classifyDiff("programCode", "A", "B")], anomalies: ["deadline_earlier"] });
    const other = item({ id: "d", diffs: [classifyDiff("requirements.degree.minLevel", "bachelor", "master")] });
    const { accept, refuse } = selectBulkAccept([expected, fee, flagged, other]);
    expect(accept.map((i) => i.id)).toEqual(["a"]);
    expect(refuse.map((r) => r.item.id).sort()).toEqual(["b", "c", "d"]);
  });
  it("cost preview enforces cap and skips unchanged pages", () => {
    const p = previewCost({ programmes: 500, unchanged: 300, perItemMicroUsd: 10_000, capMicroUsd: 1_000_000 });
    expect(p.itemsToExtract).toBe(200); expect(p.skippedUnchanged).toBe(300);
    expect(previewCost({ programmes: 500, unchanged: 0, perItemMicroUsd: 10_000, capMicroUsd: 1_000_000 }).withinCap).toBe(false);
  });
});

describe("scholarships", () => {
  const rows = [
    { university: "Nordtest University", programme: "Data Science", code: "NT-DS-27" },
    { university: "Västra Synthetic Institute", programme: "Sustainable Design", credits: 120 },
    { university: "Nowhere Uni", programme: "Basket Weaving" },
  ];
  it("matches by code, then name; nothing dropped", () => {
    const m = matchSiRows(rows, fixtureEditions, programs, unis);
    expect(m.map((x) => x.kind)).toEqual(["matched", "matched", "not_in_catalogue"]);
    expect(m).toHaveLength(rows.length);
  });
  it("diffs against last year and requires a source", () => {
    expect(diffSiLists(["a", "b"], ["b", "c"])).toEqual({ added: ["c"], removed: ["a"], unchanged: ["b"] });
    expect(buildSiLinks("se1", ["a"], { url: "https://x.example/si.pdf", page: 3 })[0].source.page).toBe(3);
  });
  it("dedupes the same scheme across programme pages", () => {
    expect(findDuplicateSchemes([{ id: "1", name: "Global Excellence Scholarship" }, { id: "2", name: "Global Excellence Scholarships" }, { id: "3", name: "Other" }])).toHaveLength(1);
  });
  it("blocks publishing with missing apply URL / source unless flagged unknown", () => {
    const base = { id: "e", scholarshipId: "s", cycle: 2027, requirements: { applicationMode: "separate_application" as const, eligibility: [], documents: [], essayPrompts: [], selectionCriteria: [], deadlines: { relationToAdmission: "unknown" as const }, unknownFields: [] }, sources: [], reviewStatus: "draft" as const, needsVerification: [] };
    expect(publishProblems(base).length).toBeGreaterThanOrEqual(3);
    const ok = { ...base, sources: [{ url: "https://x.example" }], requirements: { ...base.requirements, applyUrl: "https://apply.example", deadlines: { relationToAdmission: "after_admission_offer" as const } } };
    expect(publishProblems(ok)).toEqual([]);
  });
});

describe("step builder logic", () => {
  const tpl = legacyStepToTemplate({ title: "T", description: "d", instructions: ["a"], videoUrl: "https://v.example/1", buttons: [{ label: "Go", url: "https://x.example" }] }, { key: "adm.t", trackKey: "admission", id: "t1", order: 1 });
  it("legacy import yields a valid draft", () => { expect(tpl.status).toBe("draft"); expect(tpl.blocks.map((b) => b.type)).toEqual(["richText", "video", "buttons"]); expect(validateTemplate(tpl).ok).toBe(true); });
  it("strips credentials, externalAccount and Livewire handlers", () => {
    const { value, dropped } = stripLegacy([{ title: "x", externalAccount: { username: "a", password: "b" }, wireClick: "go", buttons: [{ label: "l", url: "u", jsId: 4 }], portalPassword: "p" }]);
    expect(JSON.stringify(value)).not.toMatch(/password|externalAccount|wireClick|jsId|username/i);
    expect(dropped.length).toBeGreaterThanOrEqual(4);
  });
  it("reorders blocks and finds dependency cycles", () => {
    expect(moveBlock([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(findDependencyCycle([{ key: "a", dependencies: ["b"] }, { key: "b", dependencies: ["a"] }])).toEqual(["a", "b", "a"]);
    expect(findDependencyCycle([{ key: "a", dependencies: ["b"] }, { key: "b", dependencies: [] }])).toBeNull();
  });
  it("AI output is forced to draft", () => {
    const d = asDraftFromAi({ ...tpl, status: "published", effectiveFrom: "2027-01-01T00:00:00Z" }, [{ url: "https://s.example" }]);
    expect(d.status).toBe("draft"); expect(d.effectiveFrom).toBeUndefined(); expect(d.sources).toHaveLength(1);
  });
  it("a published step needs blocks", () => expect(validateTemplate({ ...tpl, blocks: [], status: "published" }).ok).toBe(false));
});

describe("staleness and requirements form", () => {
  it("flags unverified and near-deadline editions", () => {
    const rows = stalenessBoard(fixtureEditions.map((e) => ({ ...e, needsVerification: ["deadlines"] })), new Date("2027-01-01T00:00:00Z"));
    expect(rows.length).toBe(2); expect(rows[0].reasons.join()).toMatch(/Unverified fields within 30 days/);
  });
  it("parses typed requirements with provenance", () => {
    const f: Record<string, string> = { "degree.minLevel": "bachelor", "degree.acceptedFields": "cs, math", "degree.mandatory": "on", "degree.sourceUrl": "https://u.example/req", "degree.verifiedAt": "2026-12-01", "lang.0.test": "ielts_academic", "lang.0.minOverall": "6.5", "lang.0.mandatory": "on", "doc.0.type": "sop", "doc.0.wordLimit": "600", "doc.0.required": "on" };
    const r = parseRequirementsForm((k) => f[k]);
    expect(r.degree?.acceptedFields).toEqual(["cs", "math"]); expect(r.degree?.provenance?.verification).toBe("verified");
    expect(r.languages[0].minOverall).toBe(6.5); expect(r.documents[0].wordLimit).toBe(600);
  });
});
