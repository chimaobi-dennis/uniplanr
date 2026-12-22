import { emptyFacts } from "../validation";
import type { Edition, ExtractedFacts, Program } from "../types";

export const f = <T,>(value: T, quote = "q", confidence = 0.95) => ({ value, quote, confidence, status: "extracted" as const });

export function facts(over: Partial<ExtractedFacts> = {}): ExtractedFacts {
  return {
    ...emptyFacts(),
    credits: f(120),
    durationMonths: f(24),
    tuitionCurrency: f("SEK"),
    tuitionTotal: f(280000),
    tuitionFirstInstalment: f(70000),
    deadlines: f([{ round: "main", at: "2027-01-15T23:59:00Z", timeZone: "Europe/Stockholm" }]),
    languageTests: f([{ test: "IELTS", minOverall: 6.5, minSubscore: 5.5 }]),
    documents: f([{ documentTypeId: "cv", required: true, wordLimit: null, pageLimit: 2, format: null, instructions: null, aiPolicy: null, quote: "CV" }]),
    ...over,
  };
}

export function program(id: string, name: string, university = "Luleå University of Technology", codes: [string, string][] = []): Program {
  return { id, slug: id, name, university, level: "master", language: "English", codeHistory: codes.map(([code, admissionPeriod]) => ({ code, admissionPeriod })) };
}

export function edition(id: string, programId: string, code: string, over: Partial<Edition> = {}): Edition {
  return {
    id, programId, programCode: code, admissionPeriod: "ht26", academicYear: "2026/27", status: "closed", reviewStatus: "published",
    facts: facts(), editorial: null, sourceUrls: [], verifiedAt: "2026-01-01T00:00:00Z", clonedFromEditionId: null, ...over,
  };
}
