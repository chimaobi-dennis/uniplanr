import { defineSuite, exact, setOverlap } from "../_harness";
import { detectAnomalies, diffFacts, isExpectedChange } from "../../src/modules/ingestion/diff";
import { matchListingToProgram, type Listing } from "../../src/modules/ingestion/matching";
import { emptyFacts } from "../../src/modules/ingestion/validation";
import type { ExtractedFacts, Level, Program } from "../../src/modules/ingestion/types";

interface CatalogueEntry { id: string; name: string; university: string; level: Level; language: string; codes: string[] }
interface PlainFacts {
  credits?: number; durationMonths?: number; tuitionTotal?: number; tuitionFirstInstalment?: number;
  deadlines?: { round: string; at: string; timeZone: string }[];
  languageTests?: { test: string; minOverall: number; minSubscore: number | null }[];
  documents?: string[];
}
type In =
  | { kind: "match"; listing: Listing; catalogue: CatalogueEntry[] }
  | { kind: "anomaly"; before: PlainFacts; after: PlainFacts };
interface Out { verdict: string; flags: string[]; bulkAcceptable: boolean }

const fld = <T,>(v: T | undefined) => (v === undefined ? { value: null, quote: null, confidence: 0, status: "unknown" as const } : { value: v, quote: "q", confidence: 1, status: "extracted" as const });
function toFacts(p: PlainFacts): ExtractedFacts {
  return {
    ...emptyFacts(),
    credits: fld(p.credits), durationMonths: fld(p.durationMonths), tuitionTotal: fld(p.tuitionTotal), tuitionFirstInstalment: fld(p.tuitionFirstInstalment),
    deadlines: fld(p.deadlines), languageTests: fld(p.languageTests),
    documents: fld(p.documents?.map((d) => ({ documentTypeId: d, required: true, wordLimit: null, pageLimit: null, format: null, instructions: null, aiPolicy: null, quote: d }))),
  } as ExtractedFacts;
}

export default defineSuite<In, Out>({
  name: "ingestion",
  version: "1",
  dataset: "dataset.json",
  run: (input) => {
    if (input.kind === "match") {
      const programs: Program[] = input.catalogue.map((c) => ({ id: c.id, slug: c.id, name: c.name, university: c.university, level: c.level, language: c.language, codeHistory: c.codes.map((code) => ({ code, admissionPeriod: "ht26" })) }));
      const r = matchListingToProgram(input.listing, programs);
      return { verdict: r.verdict, flags: [], bulkAcceptable: false };
    }
    const before = toFacts(input.before);
    const diffs = diffFacts(before, toFacts(input.after));
    const an = detectAnomalies(diffs);
    return { verdict: "", flags: [...new Set(an.map((a) => a.kind))], bulkAcceptable: isExpectedChange(diffs, an, false, before) && diffs.length > 0 };
  },
  scorers: [
    exact<Out>({ name: "match-verdict", actual: (o) => o.verdict, expected: ({ case: c }) => (c.expected as { verdict?: string }).verdict ?? o_skip(c) }),
    setOverlap<Out>({ name: "anomaly-flags", actual: (o) => o.flags, expected: (c) => (c.expected as { flags?: string[] }).flags ?? [] }),
  ],
  thresholds: { passRate: 0.95, tagPassRate: { safety: 1 } },
});

// Anomaly cases have no verdict: compare "" to "".
function o_skip(_c: unknown): string { return ""; }
