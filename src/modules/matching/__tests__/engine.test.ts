import { describe, expect, it } from "vitest";
import { evaluateEligibility, createFakeMatching, FIXTURE_EDITIONS, FIXTURE_PROFILE, guardExplanation, explainMatch, matchEditions, type MatchEdition, type MatchProfile } from "../engine";

const now = new Date("2026-12-22T12:00:00Z");
const ed = (id = "ed-cs-ai") => FIXTURE_EDITIONS.find((e) => e.id === id)!;
const prof = (o: Partial<MatchProfile> = {}): MatchProfile => ({ ...FIXTURE_PROFILE, ...o });
const crit = (v: ReturnType<typeof evaluateEligibility>, k: string) => v.criteria.find((c) => c.key === k)!;

describe("eligibility", () => {
  it("eligible when everything verified is met", () => {
    const v = evaluateEligibility(prof(), ed(), { now });
    expect(v.verdict).toBe("eligible");
    expect(v.blocking).toEqual([]);
  });
  it("unmet non-remediable degree level -> not_eligible", () => {
    const v = evaluateEligibility(prof({ degree: { level: "upper_secondary", status: "completed", fieldKey: "computer_science" } }), ed(), { now });
    expect(v.verdict).toBe("not_eligible");
  });
  it("degree in progress finishing before start -> unclear (remediable)", () => {
    const v = evaluateEligibility(prof({ degree: { level: "bachelor", status: "in_progress", fieldKey: "computer_science", expectedCompletion: "2027-06-30" } }), ed(), { now });
    expect(crit(v, "degree_level").remediable).toBe(true);
    expect(v.verdict).toBe("unclear");
  });
  it("degree in progress with no completion date is unverified, never eligible", () => {
    const v = evaluateEligibility(prof({ degree: { level: "bachelor", status: "in_progress", fieldKey: "computer_science" } }), ed(), { now });
    expect(v.verdict).toBe("unclear");
  });
  it("field not accepted -> not_eligible; related-only -> unclear", () => {
    expect(evaluateEligibility(prof({ degree: { level: "bachelor", status: "completed", fieldKey: "law" } }), ed(), { now }).verdict).toBe("not_eligible");
    const v = evaluateEligibility(prof({ degree: { level: "bachelor", status: "completed", fieldKey: "data_science" } }), ed(), { now });
    expect(crit(v, "field").status).toBe("unverified");
    expect(v.verdict).toBe("unclear");
  });
  it("language: below minimum with time to retake is remediable -> unclear", () => {
    const v = evaluateEligibility(prof({ languageTests: [{ test: "IELTS", overall: 6, takenOn: "2026-10-01" }] }), ed(), { now });
    expect(crit(v, "language").reason).toBe("can_obtain_before_deadline");
    expect(v.verdict).toBe("unclear");
  });
  it("language: no test and too late -> not_eligible", () => {
    const v = evaluateEligibility(prof({ languageTests: [] }), ed(), { now: new Date("2027-01-10T12:00:00Z") });
    expect(crit(v, "language").reason).toBe("too_late_to_obtain");
    expect(v.verdict).toBe("not_eligible");
  });
  it("language: planned test before deadline", () => {
    const v = evaluateEligibility(prof({ languageTests: [], plannedTests: [{ test: "IELTS", plannedOn: "2027-01-02" }] }), ed(), { now });
    expect(crit(v, "language").reason).toBe("test_planned");
    expect(v.verdict).toBe("unclear");
  });
  it("language: subscore below minimum is unmet", () => {
    const v = evaluateEligibility(prof({ languageTests: [{ test: "IELTS", overall: 7, subscoreMin: 5, takenOn: "2026-10-01" }] }), ed(), { now });
    expect(crit(v, "language").status).toBe("unmet");
  });
  it("language: unknown subscore when one is required is unverified", () => {
    const v = evaluateEligibility(prof({ languageTests: [{ test: "IELTS", overall: 7, takenOn: "2026-10-01" }] }), ed(), { now });
    expect(crit(v, "language").status).toBe("unverified");
    expect(v.verdict).not.toBe("eligible");
  });
  it("language: expired test is ignored", () => {
    const v = evaluateEligibility(prof({ languageTests: [{ test: "IELTS", overall: 8, subscoreMin: 7, takenOn: "2024-06-01" }] }), ed(), { now });
    expect(crit(v, "language").status).toBe("unmet");
  });
  it("language: unlisted test (Duolingo) only converts to unverified, never met", () => {
    const v = evaluateEligibility(prof({ languageTests: [{ test: "Duolingo", overall: 150, takenOn: "2026-10-01" }] }), ed(), { now });
    expect(crit(v, "language").status).toBe("unverified");
    expect(crit(v, "language").tablesVersion).toBeDefined();
    expect(v.verdict).toBe("unclear");
  });
  it("language: exemption by nationality", () => {
    const e: MatchEdition = { ...ed(), requirements: { ...ed().requirements, language: { tests: [{ test: "IELTS", minOverall: 6.5 }], exemptNationalities: ["GB"] } } };
    expect(evaluateEligibility(prof({ nationality: "GB", languageTests: [] }), e, { now }).verdict).toBe("eligible");
  });
  it("prerequisite credits: missing mandatory -> not_eligible; unknown list -> unclear", () => {
    expect(evaluateEligibility(prof({ completedCredits: [{ area: "mathematics", credits: 5 }] }), ed(), { now }).verdict).toBe("not_eligible");
    expect(evaluateEligibility(prof({ completedCredits: undefined }), ed(), { now }).verdict).toBe("unclear");
  });
  it("edition with unknown mandatory sections can never be eligible", () => {
    const e: MatchEdition = { ...ed(), requirements: { ...ed().requirements, unknown: ["language"] } };
    expect(evaluateEligibility(prof(), e, { now }).verdict).toBe("unclear");
  });
  it("grade: same scale verified; cross scale unverified -> likely", () => {
    const e: MatchEdition = { ...ed(), requirements: { ...ed().requirements, minGrade: { value: 3, scale: "gpa_4", mandatory: false } } };
    expect(evaluateEligibility(prof({ grade: { value: 3.5, scale: "gpa_4" } }), e, { now }).verdict).toBe("eligible");
    expect(evaluateEligibility(prof({ grade: { value: 2.5, scale: "gpa_4" } }), e, { now }).verdict).toBe("likely");
    const x = evaluateEligibility(prof({ grade: { value: 4.5, scale: "cgpa_5_ng" } }), e, { now });
    expect(crit(x, "grade").reason).toBe("scale_mismatch_unverified");
    expect(x.verdict).toBe("likely");
  });
  it("mandatory grade below minimum -> not_eligible", () => {
    const e: MatchEdition = { ...ed(), requirements: { ...ed().requirements, minGrade: { value: 3, scale: "gpa_4", mandatory: true } } };
    expect(evaluateEligibility(prof({ grade: { value: 2.5, scale: "gpa_4" } }), e, { now }).verdict).toBe("not_eligible");
  });
  it("deadline passed / closed -> not_eligible", () => {
    expect(evaluateEligibility(prof(), ed(), { now: new Date("2027-01-16T12:00:00Z") }).verdict).toBe("not_eligible");
    expect(evaluateEligibility(prof(), { ...ed(), status: "closed" }, { now }).verdict).toBe("not_eligible");
  });
  it("deadline respects its offset: 23:59 Stockholm is still open at 22:30Z", () => {
    expect(crit(evaluateEligibility(prof(), ed(), { now: new Date("2027-01-15T22:30:00Z") }), "deadline").status).toBe("met");
    expect(crit(evaluateEligibility(prof(), ed(), { now: new Date("2027-01-15T23:00:00Z") }), "deadline").status).toBe("unmet");
  });
  it("budget is informational and never changes the verdict", () => {
    const v = evaluateEligibility(prof({ nationality: "NG", budgetSekPerYear: 1000, languageTests: FIXTURE_PROFILE.languageTests }), ed(), { now });
    expect(crit(v, "budget").status).toBe("unmet");
    expect(v.verdict).toBe("eligible");
    expect(v.missing.map((m) => m.key)).toContain("budget");
  });
  it("EU students pay no tuition", () => {
    const v = evaluateEligibility(prof({ nationality: "DE", budgetSekPerYear: 0, languageTests: [{ test: "IELTS", overall: 7, subscoreMin: 6, takenOn: "2026-10-01" }] }), ed(), { now });
    expect(crit(v, "budget").status).toBe("met");
  });
  it("is deterministic", () => {
    expect(evaluateEligibility(prof(), ed(), { now })).toEqual(evaluateEligibility(prof(), ed(), { now }));
  });
});

describe("matchPrograms / service", () => {
  it("orders eligible before close and hides not_eligible by default", async () => {
    const svc = createFakeMatching();
    const r = await svc.matchPrograms(prof({ languageTests: [] , degree: { level: "bachelor", status: "completed", fieldKey: "computer_science" } }));
    expect(r.every((m) => m.tier !== "not_eligible")).toBe(true);
    const tiers = r.map((m) => m.tier);
    expect(tiers).toEqual([...tiers].sort((a, b) => ["eligible", "likely", "close"].indexOf(a) - ["eligible", "likely", "close"].indexOf(b)));
    expect(r[0].missing.length + (r[0].tier === "eligible" ? 1 : 0)).toBeGreaterThan(0);
  });
  it("ranks by fit within a tier", () => {
    const base = ed("ed-biz");
    const a: MatchEdition = { ...base, id: "a", keywords: ["x"], requirements: { ...base.requirements, language: undefined } };
    const b: MatchEdition = { ...a, id: "b", keywords: ["machine learning"] };
    const r = matchEditions(prof(), [a, b], {}, now);
    expect(r.map((m) => m.edition.id)).toEqual(["b", "a"]);
  });
  it("1,000 editions in under 50ms", () => {
    const eds = Array.from({ length: 1000 }, (_, i) => ({ ...ed(), id: `e${i}`, programId: `p${i}` }));
    matchEditions(prof(), eds, {}, now); // warm
    const t = performance.now();
    matchEditions(prof(), eds, {}, now);
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe("scholarships", () => {
  it("full vs teaser: same real count, teaser has no items", async () => {
    const svc = createFakeMatching();
    const full = await svc.findScholarships(prof(), "full");
    const tease = await svc.findScholarships(prof(), "teaser");
    expect(full.kind).toBe("full");
    expect(full.count).toBe(1);
    expect(tease).toEqual({ kind: "teaser", count: 1 });
    expect(JSON.stringify(tease)).not.toContain("sch-ed-1");
  });
  it("requires nationality criteria", async () => {
    const svc = createFakeMatching();
    expect((await svc.scholarshipTeaser(prof({ nationality: "FR" }))).count).toBe(0);
  });
  it("draft link does not count; unlinked programme not counted", async () => {
    const svc = createFakeMatching();
    // ed-biz link is draft; student matched there but link unpublished
    const items = await svc.findScholarships(prof(), "full");
    expect(items.kind === "full" && items.items[0].programEditionIds).toEqual(["ed-cs-ai"]);
  });
  it("programme not eligible -> scholarship not counted", async () => {
    const svc = createFakeMatching();
    expect((await svc.scholarshipTeaser(prof({ degree: { level: "bachelor", status: "completed", fieldKey: "law" } }))).count).toBe(0);
  });
});

describe("explanations", () => {
  it("guard rejects overclaims and falls back to deterministic text", async () => {
    expect(guardExplanation("You are eligible!", "unclear")).toBe(false);
    expect(guardExplanation("You are not eligible.", "eligible")).toBe(false);
    const e = await explainMatch(prof({ languageTests: [] }), ed(), { now, explain: async () => "You are eligible, guaranteed." });
    expect(e.source).toBe("deterministic");
    expect(e.verdict).toBe("unclear");
  });
  it("caches llm text and survives provider failure", async () => {
    let calls = 0;
    const cache = (await import("../engine")).createMemoryCache();
    const explain = async () => { calls++; return "Good fit because of your CS background."; };
    const a = await explainMatch(prof(), ed(), { now, explain, cache });
    const b = await explainMatch(prof(), ed(), { now, explain, cache });
    expect([a.source, b.source, calls]).toEqual(["llm", "cache", 1]);
    const c = await explainMatch(prof({ nationality: "GH" }), ed(), { now, explain: async () => { throw new Error("budget"); } });
    expect(c.source).toBe("deterministic");
  });
  it("facts sent to the LLM carry no personal details", async () => {
    let seen = "";
    await explainMatch(prof(), ed(), { now, explain: async (f) => { seen = JSON.stringify(f); return "ok fine"; } });
    expect(seen).not.toContain("NG");
    expect(seen).not.toContain("2026-10-01");
  });
});
