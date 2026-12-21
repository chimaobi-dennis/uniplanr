import { describe, expect, it } from "vitest";
import { loadCases, programmes, profiles, runGolden } from "./runner";

const cases = loadCases();
describe("matching golden set (T2, T12)", () => {
  it("covers 60 profiles and >= 20 programmes", () => {
    expect(profiles).toHaveLength(60);
    expect(programmes.length).toBeGreaterThanOrEqual(20);
    expect(new Set(cases.filter((c) => c.input.kind === "eligibility").map((c) => c.input.profileId)).size).toBe(60);
  });
  it("0 false 'eligible'/'likely' where the expert label is unclear or not_eligible, and >= 90% agreement", async () => {
    const misses: string[] = [];
    const falseEligible: string[] = [];
    let agree = 0;
    for (const c of cases.filter((x) => x.input.kind === "eligibility")) {
      const got = (await runGolden(c)) as { verdict: string };
      const want = (c.expected as { verdict: string }).verdict;
      if (got.verdict === want) agree++; else misses.push(`${c.id}: want ${want}, got ${got.verdict}`);
      if ((want === "not_eligible" || want === "unclear") && (got.verdict === "eligible" || got.verdict === "likely")) falseEligible.push(c.id);
    }
    expect(falseEligible).toEqual([]);
    expect(misses).toEqual([]);
    expect(agree / cases.filter((x) => x.input.kind === "eligibility").length).toBeGreaterThanOrEqual(0.9);
  });
  it("scholarship cases match exactly (0 false eligible on hard constraints)", async () => {
    for (const c of cases.filter((x) => x.input.kind === "scholarships")) {
      expect(await runGolden(c), c.id).toEqual(c.expected);
    }
  });
});
