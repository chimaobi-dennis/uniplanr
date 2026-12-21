import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createMatchingService, type MatchEdition, type MatchProfile, type ScholarshipEdition } from "../../src/modules/matching/engine";

const dir = join(__dirname, "golden");
const load = <T>(f: string): T => JSON.parse(readFileSync(join(dir, f), "utf8"));
export const GOLDEN_NOW = new Date("2026-12-22T12:00:00Z");
export const programmes = load<MatchEdition[]>("programmes.json");
export const profiles = load<(MatchProfile & { id: string; note: string })[]>("profiles.json");
export const scholarships = load<ScholarshipEdition[]>("scholarships.json");

export interface GoldenCase { id: string; input: { kind: "eligibility" | "scholarships"; profileId: string; editionId?: string }; expected: Record<string, unknown>; tags: string[] }
export function loadCases(): GoldenCase[] {
  return readFileSync(join(__dirname, "dataset.jsonl"), "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("//")).map((l) => JSON.parse(l));
}

const service = createMatchingService({
  editions: { list: async () => programmes }, scholarships: { list: async () => scholarships }, now: () => GOLDEN_NOW,
});
const strip = (p: MatchProfile & { id: string; note: string }): MatchProfile => {
  const rest: Record<string, unknown> = { ...p };
  delete rest.id; delete rest.note;
  return rest as unknown as MatchProfile;
};

export type GoldenOutput = { verdict: string } | { scholarshipEditionIds: string[]; count: number };
export async function runGolden(c: GoldenCase): Promise<GoldenOutput> {
  const prof = profiles.find((p) => p.id === c.input.profileId);
  if (!prof) throw new Error(`unknown profile ${c.input.profileId}`);
  if (c.input.kind === "eligibility") return { verdict: (await service.evaluateEligibility(strip(prof), c.input.editionId!)).verdict };
  const r = await service.findScholarships(strip(prof), "full");
  if (r.kind !== "full") throw new Error("expected full");
  return { scholarshipEditionIds: r.items.map((i) => i.scholarshipEditionId), count: r.count };
}
