import { describe, expect, it } from "vitest";
import { matchListingToProgram, resolveMatch } from "../matching";
import { matchSiRows, diffSiLists, linkDrafts } from "../si-match";
import { program } from "./helpers";

const base = { language: "English", level: "master" as const };
const progs = [
  program("p1", "Master Programme in Applied AI (Campus, Luleå)", "Luleå University of Technology", [["LTU-97396", "ht26"]]),
  program("p2", "Master's Programme in Data Science"),
  program("p3", "Master's Programme in Data Science - track Machine Learning"),
];

describe("edition matching", () => {
  it("exact by current/historic code", () => {
    const r = matchListingToProgram({ ...base, programCode: "LTU-97396", name: "Whatever renamed", university: "Anything" }, progs);
    expect(r).toMatchObject({ verdict: "same", method: "code_history", programId: "p1", confidence: 1 });
  });
  it("same by normalised name when the code changed", () => {
    const r = matchListingToProgram({ ...base, programCode: "LTU-12345", name: "Applied AI, Master Programme", university: "Luleå University of Technology" }, progs);
    expect(r.verdict).toBe("same");
    expect(r.method).toBe("identity");
    expect(r.evidence.length).toBeGreaterThan(2);
  });
  it("different when nothing is similar or university differs", () => {
    expect(matchListingToProgram({ ...base, programCode: "X-1", name: "Marine Biology", university: "Luleå University of Technology" }, progs).verdict).toBe("different");
    expect(matchListingToProgram({ ...base, programCode: "X-2", name: "Applied AI", university: "Lund University" }, progs).verdict).toBe("different");
  });
  it("different level or language blocks identity", () => {
    expect(matchListingToProgram({ programCode: "X-3", name: "Applied AI", university: "Luleå University of Technology", level: "bachelor", language: "English" }, progs).verdict).toBe("different");
  });
  it("track variants are unsure, never silently same", () => {
    const r = matchListingToProgram({ ...base, programCode: "X-4", name: "Data Science - track Visualisation", university: "Luleå University of Technology" }, progs);
    expect(r.verdict).toBe("unsure");
    expect(r.candidates.length).toBeGreaterThan(0);
  });
  it("AI only resolves unsure, below threshold stays unsure, never auto-same", async () => {
    const l = { ...base, programCode: "X-4", name: "Data Science - track Visualisation", university: "Luleå University of Technology" };
    let calls = 0;
    const lowAi = async () => { calls++; return { verdict: "same" as const, confidence: 0.6, reasons: ["maybe"], evidence: [] }; };
    const r1 = await resolveMatch(l, progs, lowAi);
    expect(r1.verdict).toBe("unsure");
    expect(r1.preselected).toBe(false);
    const hiAi = async () => { calls++; return { verdict: "same" as const, confidence: 0.95, reasons: ["same programme"], evidence: [{ field: "name", quote: "q" }] }; };
    const r2 = await resolveMatch(l, progs, hiAi);
    expect(r2.verdict).toBe("unsure"); // still goes to queue
    expect(r2.preselected).toBe(true);
    // exact code: AI is not called
    const before = calls;
    await resolveMatch({ ...base, programCode: "LTU-97396", name: "x", university: "y" }, progs, hiAi);
    expect(calls).toBe(before);
  });
});

describe("SI matching", () => {
  const eds = [
    { editionId: "e1", programCode: "LTU-97396", name: "Master Programme in Applied AI (Campus, Luleå)", university: "Luleå University of Technology", credits: 120 },
    { editionId: "e2", programCode: "KTH-E0701", name: "Aerospace Engineering", university: "KTH Royal Institute of Technology", credits: 120 },
  ];
  const row = (o: object) => ({ university: "", programName: "", programCode: null, credits: null, notes: null, page: 1, ...o });
  it("code, then name, ambiguous and not-in-catalogue", () => {
    const m = matchSiRows(
      [
        row({ university: "Luleå University of Technology", programName: "x", programCode: "LTU-97396" }),
        row({ university: "KTH Royal Institute of Technology", programName: "Aerospace Engineering", credits: 120 }),
        row({ university: "KTH Royal Institute of Technology", programName: "Quantum Gardening" }),
        row({ university: "Lund University", programName: "Anything" }),
      ],
      eds,
    );
    expect(m.map((x) => x.kind)).toEqual(["matched", "matched", "not_in_catalogue", "not_in_catalogue"]);
    expect(linkDrafts(m, "si.pdf")).toHaveLength(2);
  });
  it("diffs lists: added, removed (dropped), unchanged", () => {
    expect(diffSiLists(["a", "b"], ["b", "c"])).toEqual({ added: ["c"], removed: ["a"], unchanged: ["b"] });
  });
});
