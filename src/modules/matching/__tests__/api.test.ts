import { describe, expect, it } from "vitest";
import type { Entitlements, StudentProfile } from "@/contracts";
import { createMatchingFake } from "../index";
import { createCatalogFake } from "../../catalog";

const profile = (o: Partial<StudentProfile["academic"]> = {}): StudentProfile => ({
  id: "pr1", userId: null, anonymousId: "anon", version: 3, updatedAt: "2026-12-20T10:00:00Z",
  personal: { nationality: "NG" },
  academic: {
    highestDegree: { level: "bachelor", field: "computer_science", country: "NG", expected: false },
    grade: { scale: "gpa_4", value: 3.4 }, coursework: [{ subject: "mathematics", credits: 20 }],
    languageTests: [{ test: "ielts_academic", overall: 7, subscores: { reading: 7, writing: 6, listening: 7, speaking: 6.5 }, year: 2026, planned: false }],
    ...o,
  },
  preferences: { desiredDegreeType: "master", interestKeywords: ["machine learning"], desiredFields: [], studyEnvironments: [] },
});
const ent = (scholarshipMatching: boolean) => ({ features: { scholarshipMatching } }) as Entitlements;
const api = createMatchingFake();

describe("MatchingApi (contracts)", () => {
  it("evaluates a contract profile against a contract edition", async () => {
    const view = (await createCatalogFake().getEdition("ed_ds_ht2027"))!;
    const r = await api.evaluateEligibility(profile(), view);
    expect(r.verdict).toBe("eligible");
    expect(r.profileVersion).toBe(3);
    expect(r.criteria.find((c) => c.kind === "language")?.status).toBe("met");
  });
  it("missing profile data is unverified with the field to ask for, never eligible", async () => {
    const view = (await createCatalogFake().getEdition("ed_ds_ht2027"))!;
    const r = await api.evaluateEligibility(profile({ languageTests: [], coursework: [] }), view);
    expect(r.verdict).not.toBe("eligible");
    const course = r.criteria.find((c) => c.criterionId === "prerequisite:mathematics")!;
    expect(course.status).toBe("unverified");
    expect(course.missingProfileField).toBe("academic.coursework");
  });
  it("no degree field -> unclear", async () => {
    const view = (await createCatalogFake().getEdition("ed_ds_ht2027"))!;
    const r = await api.evaluateEligibility(profile({ highestDegree: { level: "bachelor", expected: false } }), view);
    expect(r.verdict).toBe("unclear");
  });
  it("matchPrograms ranks and explains what is missing", async () => {
    const r = await api.matchPrograms(profile());
    expect(r[0].programEditionId).toBe("ed_ds_ht2027");
    expect(r.map((x) => x.rank)).toEqual(r.map((_, i) => i + 1));
    expect(r[0].fitReasons.length).toBeGreaterThan(0);
  });
  it("scholarship teaser vs full by entitlement, same count", async () => {
    const p = profile();
    const t = await api.matchScholarships(p, ent(false));
    const f = await api.matchScholarships(p, ent(true));
    expect(t.count).toBe(1);
    expect(t.full).toBeNull();
    expect(f.count).toBe(t.count);
    expect(f.full?.[0].scholarshipEditionId).toBe("sch_ed_1");
  });
  it("explainMatch degrades to deterministic text without an explain function", async () => {
    expect(await api.explainMatch(profile(), "ed_ds_ht2027")).toContain("Uniplanr does not submit");
  });
});
