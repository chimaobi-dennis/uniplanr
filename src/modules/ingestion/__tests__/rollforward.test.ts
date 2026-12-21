import { describe, expect, it } from "vitest";
import { detectAnomalies, diffFacts } from "../diff";
import { bulkAcceptable, BudgetExceeded, charge, cloneToDraft, previewCost, rollForward } from "../rollforward";
import { edition, f, facts, program } from "./helpers";

const shift = (iso: string, years = 1) => { const d = new Date(iso); d.setUTCFullYear(d.getUTCFullYear() + years); return d.toISOString(); };
const dl = (at: string) => f([{ round: "main", at, timeZone: "Europe/Stockholm" }]);

describe("anomalies", () => {
  const prev = facts();
  const anomalies = (next: ReturnType<typeof facts>) => detectAnomalies(diffFacts(prev, next)).map((a) => a.kind);
  it("fee +-25%", () => {
    expect(anomalies(facts({ tuitionTotal: f(280000 * 1.26) }))).toContain("fee_change_over_25pct");
    expect(anomalies(facts({ tuitionTotal: f(280000 * 0.7) }))).toContain("fee_change_over_25pct");
    expect(anomalies(facts({ tuitionTotal: f(280000 * 1.08) }))).toEqual([]);
  });
  it("earlier deadline", () => {
    expect(anomalies(facts({ deadlines: dl("2027-12-01T23:59:00Z") }))).toContain("deadline_earlier");
    expect(anomalies(facts({ deadlines: dl(shift("2027-01-15T23:59:00Z")) }))).toEqual([]);
  });
  it("credits/duration changed", () => {
    expect(anomalies(facts({ credits: f(90) }))).toContain("credits_changed");
    expect(anomalies(facts({ durationMonths: f(12) }))).toContain("duration_changed");
  });
  it("lowered language score, removed requirement", () => {
    expect(anomalies(facts({ languageTests: f([{ test: "IELTS", minOverall: 6.0, minSubscore: 5.5 }]) }))).toContain("language_score_lowered");
    expect(anomalies(facts({ documents: f([]) }))).toContain("requirement_removed");
  });
  it("raised score is not an anomaly", () => {
    expect(anomalies(facts({ languageTests: f([{ test: "IELTS", minOverall: 7, minSubscore: 5.5 }]) }))).toEqual([]);
  });
});

describe("clone to draft", () => {
  it("flags time-sensitive fields and resets review state", () => {
    const d = cloneToDraft(edition("e1", "p1", "LTU-1"), "e2", "ht27", "2027/28");
    expect(d.reviewStatus).toBe("draft");
    expect(d.clonedFromEditionId).toBe("e1");
    expect(d.facts.deadlines.status).toBe("needs_verification");
    expect(d.facts.tuitionTotal.status).toBe("needs_verification");
    expect(d.facts.credits.status).toBe("extracted");
    expect(d.verifiedAt).toBeNull();
  });
});

describe("roll-forward", () => {
  const progs = [program("p1", "Applied AI"), program("p2", "Robotics"), program("p3", "Optics"), program("p4", "Sound Design")];
  const prevEds = progs.map((p, i) => edition(`e${i + 1}`, p.id, `LTU-${i + 1}`));
  const l = (code: string, name: string) => ({ programCode: code, name, university: "Luleå University of Technology", level: "master" as const, language: "English" });
  const shifted = facts({ deadlines: dl(shift("2027-01-15T23:59:00Z")) });

  it("matches by identity, flags unmatched old, bulk-accepts only anomaly-free expected changes", async () => {
    const rows = await rollForward({
      programs: progs,
      prevEditions: prevEds,
      listings: [l("LTU-9001", "Applied AI"), l("LTU-9002", "Robotics"), l("LTU-9003", "Marine Biology")],
      newFacts: { "LTU-9001": shifted, "LTU-9002": facts({ deadlines: dl(shift("2027-01-15T23:59:00Z")), tuitionTotal: f(400000) }) },
    });
    const byCode = Object.fromEntries(rows.filter((r) => r.listing).map((r) => [r.listing!.programCode, r]));
    expect(byCode["LTU-9001"].kind).toBe("matched");
    expect(byCode["LTU-9001"].bulkAcceptable).toBe(true);
    expect(byCode["LTU-9002"].anomalies.map((a) => a.kind)).toEqual(["fee_change_over_25pct"]);
    expect(byCode["LTU-9002"].bulkAcceptable).toBe(false);
    expect(byCode["LTU-9003"].kind).toBe("new_program");
    expect(rows.filter((r) => r.kind === "missing_this_year").map((r) => r.programId).sort()).toEqual(["p3", "p4"]);
    expect(bulkAcceptable(rows).map((r) => r.listing!.programCode)).toEqual(["LTU-9001"]);
  });

  it("budget cap stops AI calls", async () => {
    const amb = [program("p1", "Data Science"), program("p2", "Data Science - track ML")];
    const listing = { programCode: "N-1", name: "Data Science - track Viz", university: "Luleå University of Technology", level: "master" as const, language: "English" };
    await expect(
      rollForward({
        programs: amb, prevEditions: [], listings: [listing], newFacts: {},
        budget: { capUsd: 0.0005, spentUsd: 0 },
        ai: { match: async () => ({ verdict: "unsure", confidence: 0.5, reasons: [], evidence: [] }) },
      }),
    ).rejects.toBeInstanceOf(BudgetExceeded);
    const b = { capUsd: 1, spentUsd: 0.99 };
    expect(() => charge(b, 0.02)).toThrow(BudgetExceeded);
  });

  it("cost preview skips hash-unchanged pages", () => {
    const p = previewCost({
      prevEditions: [{ id: "a", contentHash: "h1" }, { id: "b", contentHash: "h2" }, { id: "c", contentHash: null }],
      newHashes: { a: "h1", b: "changed", c: "x" }, ambiguousExpected: 2, capUsd: 1,
    });
    expect(p).toMatchObject({ pagesSkippedUnchanged: 1, pagesToExtract: 2, withinBudget: true });
    expect(previewCost({ prevEditions: [{ id: "a", contentHash: null }], newHashes: {}, ambiguousExpected: 0, capUsd: 0.0001 }).withinBudget).toBe(false);
  });
});
