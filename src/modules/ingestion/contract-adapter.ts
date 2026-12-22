import type { EditionDeadlines, ProgramRequirements, Tuition } from "@/contracts";
import type { ExtractedFacts, FactKey } from "./types";

const TEST_MAP: Record<string, ProgramRequirements["languages"][number]["test"]> = {
  IELTS: "ielts_academic", TOEFL: "toefl_ibt", PTE: "pte_academic", DUOLINGO: "duolingo", CAMBRIDGE: "cambridge_c1", SWEDISHB6: "swedish_english_6",
};
const LEVEL_MAP: Record<string, string> = { bachelor: "bachelor", master: "master", phd: "phd" };

export interface EditionPatch {
  startDate?: string;
  deadlines: EditionDeadlines;
  tuition: Tuition;
  requirements: ProgramRequirements;
  needsVerification: string[];
}

const minor = (v: number | null) => (v == null ? undefined : Math.round(v * 100));

/** Map extracted facts (value+quote+confidence) to the contract's typed edition fields. Unknown stays absent and is listed in needsVerification. */
export function factsToEditionPatch(facts: ExtractedFacts, sourceUrl: string, verifiedAt?: string): EditionPatch {
  const prov = (f: { quote: string | null; status: string }) => ({
    source: { url: sourceUrl, ...(f.quote ? { quote: f.quote } : {}) },
    verification: f.status === "edited" ? ("verified" as const) : f.status === "extracted" ? ("unverified" as const) : ("needs_verification" as const),
    ...(f.status === "edited" && verifiedAt ? { verifiedAt } : {}),
  });
  const needs: string[] = [];
  (Object.keys(facts) as FactKey[]).forEach((k) => {
    if (facts[k].status === "needs_verification" || facts[k].status === "unknown") needs.push(k);
  });

  const deadlines: EditionDeadlines = {};
  for (const d of facts.deadlines.value ?? []) {
    const dl = { at: d.at, timeZone: d.timeZone, label: d.round };
    if (/doc/i.test(d.round)) deadlines.documents ??= dl;
    else if (/late/i.test(d.round)) deadlines.lateApplication ??= dl;
    else if (/reply|accept/i.test(d.round)) deadlines.reply ??= dl;
    else deadlines.application ??= dl;
  }
  if (facts.lateApplication.value) deadlines.lateApplication = { at: facts.lateApplication.value.at, timeZone: facts.lateApplication.value.timeZone, label: facts.lateApplication.value.label };
  if (facts.deadlines.value) deadlines.provenance = prov(facts.deadlines);

  const cur = facts.tuitionCurrency.value ?? undefined;
  const money = (v: number | null) => (v != null && cur ? { amountMinor: minor(v)!, currency: cur } : undefined);
  const tuition: Tuition = {
    euFree: true,
    tuitionTotal: money(facts.tuitionTotal.value),
    tuitionFirstInstalment: money(facts.tuitionFirstInstalment.value),
    applicationFee: facts.applicationFee.value ?? undefined,
    provenance: prov(facts.tuitionTotal),
  };

  const level = facts.degreeLevel.value ? LEVEL_MAP[facts.degreeLevel.value] : undefined;
  const notes: string[] = [];
  const languages: ProgramRequirements["languages"] = [];
  for (const t of facts.languageTests.value ?? []) {
    const test = TEST_MAP[t.test.toUpperCase().replace(/\s/g, "")];
    if (!test) { notes.push(`Language test ${t.test} ${t.minOverall}`); continue; }
    languages.push({ test, minOverall: t.minOverall, minSubscore: t.minSubscore ?? undefined, exemptions: [], mandatory: true, provenance: prov(facts.languageTests) });
  }
  const requirements = {
    degree: level ? { minLevel: level, acceptedFields: facts.acceptedFields.value ?? [], mandatory: true, provenance: prov(facts.degreeLevel) } : undefined,
    grade: facts.minGrade.value ? { text: `Minimum ${facts.minGrade.value.value} (${facts.minGrade.value.scale})`, mandatory: false, provenance: prov(facts.minGrade) } : undefined,
    languages,
    prerequisites: (facts.prerequisiteCredits.value ?? []).map((p) => ({ subject: p.area, minCredits: p.credits, mandatory: true, provenance: prov(facts.prerequisiteCredits) })),
    workExperienceYearsMin: facts.workExperienceMonths.value != null ? facts.workExperienceMonths.value / 12 : undefined,
    documents: (facts.documents.value ?? []).map((d) => ({
      type: d.documentTypeId, required: d.required, wordLimit: d.wordLimit ?? undefined, pageLimit: d.pageLimit ?? undefined, format: d.format ?? undefined,
      instructions: d.instructions ?? undefined, aiAssistance: d.aiPolicy ? ("restricted" as const) : ("unspecified" as const), aiAssistanceNote: d.aiPolicy ?? undefined,
      provenance: prov(facts.documents),
    })),
    selectionCriteria: facts.selectionCriteria.value ?? [],
    otherNotes: notes,
  } as unknown as ProgramRequirements;

  return { startDate: facts.startDate.value?.slice(0, 10), deadlines, tuition, requirements, needsVerification: needs };
}
