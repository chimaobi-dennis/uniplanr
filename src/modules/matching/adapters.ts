/**
 * Contract <-> engine mapping. Every simplification here is conservative: when a contract field cannot be
 * mapped exactly the engine receives "unknown" (-> unverified), never a guess that could produce `eligible`.
 */
import type {
  CriterionResult as ContractCriterion, DegreeLevel as CDegreeLevel, EligibilityResult, FitReason, Grade, LanguageTest as CTest,
  ProgramEditionView, ScholarshipEdition as CScholarshipEdition, ScholarshipProgramLink, StudentProfile,
} from "@/contracts";
import { describeCriterion } from "./describe";
import type {
  CriterionKey, CriterionResult, DegreeLevel, EligibilityVerdict, GradeScaleId, LanguageTest, MatchEdition, MatchProfile, ScholarshipEdition,
} from "./types";

const LEVEL: Record<CDegreeLevel, DegreeLevel> = { secondary: "upper_secondary", bachelor: "bachelor", master: "master", phd: "phd", other: "upper_secondary" };
const SCALE: Partial<Record<Grade["scale"], GradeScaleId>> = {
  gpa_4: "gpa_4", gpa_5: "cgpa_5_ng", gpa_10: "cgpa_10_in", percentage: "pct_100", uk_class: "uk_class", german_1_5: "de_1_5",
};
const TEST: Partial<Record<CTest, LanguageTest>> = {
  ielts_academic: "IELTS", toefl_ibt: "TOEFL", pte_academic: "PTE", cambridge_c1: "Cambridge", cambridge_c2: "Cambridge",
  duolingo: "Duolingo", swedish_english_6: "SwedishB6",
};
const WORK_BAND: Record<string, [number, number | undefined]> = { "0-1": [0, 12], "2-3": [24, 48], "4-6": [48, 84], "6+": [72, undefined] };
const key = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, "_");

function grade(g?: Grade): MatchProfile["grade"] {
  const scale = g && SCALE[g.scale];
  return g && scale ? { value: g.value, scale } : undefined;
}

export function toEngineProfile(p: StudentProfile): MatchProfile {
  const d = p.academic.highestDegree;
  const tests: NonNullable<MatchProfile["languageTests"]> = [];
  for (const t of p.academic.languageTests) {
    const test = TEST[t.test];
    if (!test || t.planned || t.overall === undefined) continue;
    const s = t.subscores;
    const all = s && [s.reading, s.writing, s.listening, s.speaking];
    tests.push({
      test, overall: t.overall,
      ...(all && all.every((x) => x !== undefined) ? { subscoreMin: Math.min(...(all as number[])) } : {}),
      // Year only: use 1 January (earliest) so a test never looks fresher than it is.
      ...(t.year ? { takenOn: `${t.year}-01-01` } : {}),
    });
  }
  const band = p.academic.workExperience ? WORK_BAND[p.academic.workExperience] : undefined;
  const b = p.preferences.budget;
  return {
    nationality: p.personal.nationality ?? "ZZ",
    degree: {
      level: d ? LEVEL[d.level] : "upper_secondary",
      status: d?.expected ? "in_progress" : "completed",
      fieldKey: d?.field ? key(d.field) : "unknown",
      // Year only: mid-year (documented assumption; Swedish proof of degree is typically due in summer).
      ...(d?.expected && d.completionYear ? { expectedCompletion: `${d.completionYear}-06-30` } : {}),
      ...(d?.country ? { institutionCountry: d.country } : {}),
    },
    ...(grade(p.academic.grade) ? { grade: grade(p.academic.grade) } : {}),
    languageTests: tests,
    ...(p.academic.coursework.length ? { completedCredits: p.academic.coursework.map((c) => ({ area: key(c.subject), credits: c.credits })) } : {}),
    ...(band ? { workExperienceMonths: band[0], ...(band[1] !== undefined ? { workExperienceMonthsMax: band[1] } : {}) } : {}),
    ...(b?.maxTuitionPerYearMinor !== undefined && b.currency === "SEK" ? { budgetSekPerYear: b.maxTuitionPerYearMinor / 100 } : {}),
    interests: [...p.preferences.interestKeywords, ...p.preferences.desiredFields],
    careerGoals: [],
    ...(p.preferences.targetIntake ? { targetIntake: p.preferences.targetIntake } : {}),
  };
}

const NEEDS: [RegExp, NonNullable<MatchEdition["requirements"]["unknown"]>[number]][] = [
  [/lang/i, "language"], [/grade/i, "minGrade"], [/degree|field/i, "acceptedFields"],
  [/prereq|credit/i, "prerequisiteCredits"], [/work/i, "workExperience"], [/doc/i, "documents"],
];

export function toEngineEdition(v: ProgramEditionView): MatchEdition {
  const { edition: e, program: pr } = v;
  const r = e.requirements;
  const unknown = new Set<NonNullable<MatchEdition["requirements"]["unknown"]>[number]>();
  for (const n of e.needsVerification) for (const [re, sec] of NEEDS) if (re.test(n)) unknown.add(sec);
  if (r.degree?.provenance?.verification === "unknown") unknown.add("acceptedFields");
  if (r.grade?.provenance?.verification === "unknown") unknown.add("minGrade");
  const langs = r.languages.filter((l) => l.mandatory);
  if (r.languages.some((l) => l.provenance?.verification === "unknown" || (l.mandatory && l.minOverall === undefined))) unknown.add("language");
  const tests = langs.flatMap((l) => {
    const test = TEST[l.test];
    return test && l.minOverall !== undefined ? [{ test, minOverall: l.minOverall, ...(l.minSubscore !== undefined ? { minSubscore: l.minSubscore } : {}) }] : [];
  });
  // A mandatory test we cannot map (e.g. 'none', unknown test) must never silently disappear.
  if (langs.some((l) => !TEST[l.test] && l.test !== "none")) unknown.add("language");
  const notes = r.languages.flatMap((l) => l.exemptions);
  const exNat = [...new Set(r.languages.flatMap((l) => l.exemptionRules?.nationalities ?? []))];
  const exEmi = r.languages.some((l) => l.exemptionRules?.englishMediumDegree);
  const months = r.workExperienceYearsMin !== undefined ? Math.round(r.workExperienceYearsMin * 12) : undefined;
  const g = r.grade?.minimum && SCALE[r.grade.minimum.scale];
  if (r.grade?.minimum && !g) unknown.add("minGrade");
  const dur = pr.durationMonths;
  const t = e.tuition.tuitionTotal;
  const annual = t && t.currency === "SEK" && dur ? Math.round((t.amountMinor / 100) / (dur / 12)) : undefined;
  const app = e.deadlines.application, docs = e.deadlines.documents;
  return {
    id: e.id, programId: e.programId, programName: pr.name, universityId: pr.universityId, universityName: v.university.name,
    status: e.status, fieldKeys: [key(pr.field)], keywords: pr.keywords, intake: e.portal.periodCode,
    startDate: e.startDate ?? (e.intakeTerm === "autumn" ? `${e.academicYear}-08-31` : `${e.academicYear}-01-15`),
    ...(app ? { deadline: { instant: app.at, ianaTimeZone: app.timeZone } } : {}),
    ...(docs ? { documentsDeadline: { instant: docs.at, ianaTimeZone: docs.timeZone } } : {}),
    tuition: { ...(annual !== undefined ? { annualSek: annual } : {}), ...(t && t.currency === "SEK" ? { totalSek: t.amountMinor / 100 } : {}), euEeaExempt: e.tuition.euFree },
    requirements: {
      degreeLevel: r.degree ? LEVEL[r.degree.minLevel] : "bachelor",
      ...(r.degree && r.degree.acceptedFields.length ? { acceptedFields: { fields: r.degree.acceptedFields.map(key), acceptRelated: false } } : {}),
      ...(r.grade?.minimum && g ? { minGrade: { value: r.grade.minimum.value, scale: g, mandatory: r.grade.mandatory } } : {}),
      ...(tests.length || notes.length ? { language: { tests, exemptNationalities: exNat, exemptDegreeCountries: [], exemptEnglishMediumDegree: exEmi, maxTestAgeMonths: 60, exemptionNotes: exNat.length || exEmi ? notes.filter(() => false) : notes } } : {}),
      prerequisiteCredits: r.prerequisites.map((x) => ({ area: key(x.subject), credits: x.minCredits, mandatory: x.mandatory })),
      ...(months !== undefined ? { workExperienceMonths: { min: months, mandatory: r.workExperienceMandatory ?? true } } : {}),
      documents: r.documents.map((d) => d.type), selectionCriteria: r.selectionCriteria,
      unknown: [...unknown],
    },
  };
}

/** Scholarship (contract) -> engine. Rules the engine cannot type go to `unknown` so they are never ignored. */
export function toEngineScholarship(ed: CScholarshipEdition, name: string, links: ScholarshipProgramLink[]): ScholarshipEdition {
  const rules = ed.requirements.eligibility;
  const crit: ScholarshipEdition["criteria"] = { unknown: [] };
  const unknown = new Set<NonNullable<ScholarshipEdition["criteria"]["unknown"]>[number]>();
  const tests: NonNullable<NonNullable<ScholarshipEdition["criteria"]["language"]>["tests"]> = [];
  for (const rule of rules) {
    if (rule.kind === "nationality") crit.nationalities = { allow: rule.include.length ? rule.include : undefined, deny: rule.exclude.length ? rule.exclude : undefined };
    else if (rule.kind === "degree_level") crit.degreeLevels = rule.levels.map((l) => LEVEL[l]);
    else if (rule.kind === "min_grade") { const sc = SCALE[rule.minimum.scale]; if (sc) crit.minGrade = { value: rule.minimum.value, scale: sc }; else unknown.add("minGrade"); }
    else if (rule.kind === "language") { const t = TEST[rule.test]; if (t) tests.push({ test: t, minOverall: rule.minOverall }); else unknown.add("language"); }
    else if (rule.kind === "work_experience") crit.workExperienceMonths = Math.round(rule.minYears * 12);
    else if (rule.kind === "age" || rule.kind === "other") unknown.add("nationalities"); // cannot evaluate: forces unclear, never eligible
  }
  if (tests.length) crit.language = { tests, exemptNationalities: [], exemptDegreeCountries: [], exemptEnglishMediumDegree: false, maxTestAgeMonths: 60, exemptionNotes: [] };
  crit.unknown = [...unknown];
  const sub = ed.requirements.deadlines.submission;
  if (!sub) throw new Error(`scholarship ${ed.id} has no submission deadline; not matchable`);
  return {
    id: ed.id, scholarshipId: ed.scholarshipId, name, status: ed.reviewStatus === "published" ? "published" : "draft",
    deadline: { instant: sub.at, ianaTimeZone: sub.timeZone }, applicationMode: ed.requirements.applicationMode, criteria: crit,
    links: links.filter((l) => l.scholarshipEditionId === ed.id).map((l) => ({ programEditionId: l.programEditionId, status: "published" as const, source: l.source.url })),
  };
}

const KIND = (k: CriterionKey): ContractCriterion["kind"] =>
  k === "degree_level" ? "degree_level" : k === "field" ? "degree_field" : k === "grade" ? "grade" : k === "language" ? "language"
  : k === "work_experience" ? "work_experience" : k === "nationality" ? "nationality" : k === "deadline" ? "deadline" : k === "budget" ? "budget"
  : k === "documents" ? "documents" : k.startsWith("prerequisite:") ? "prerequisite_credits" : "other";
const MISSING: Record<string, string> = {
  degree_level: "academic.highestDegree", field: "academic.highestDegree.field", grade: "academic.grade", language: "academic.languageTests",
  work_experience: "academic.workExperience", nationality: "personal.nationality", budget: "preferences.budget",
};
const str = (v: unknown) => (v === undefined || v === null ? undefined : String(v));

export function toContractCriterion(c: CriterionResult): ContractCriterion {
  const d = c.detail;
  const missingProfileField = c.reason === "profile_missing" ? MISSING[c.key] ?? (c.key.startsWith("prerequisite:") ? "academic.coursework" : undefined) : undefined;
  return {
    criterionId: c.key, kind: KIND(c.key), status: c.status, hard: c.severity === "mandatory",
    ...(str(d.required) ? { expected: str(d.required) } : {}), ...(str(d.actual) ? { actual: str(d.actual) } : {}),
    reason: describeCriterion(c), reasonCode: c.reason, remediable: c.remediable, ...(c.tablesVersion ? { tablesVersion: c.tablesVersion } : {}), ...(missingProfileField ? { missingProfileField } : {}),
  };
}
export function toContractResult(v: EligibilityVerdict, profileVersion: number): EligibilityResult {
  return {
    programEditionId: v.editionId, profileVersion, verdict: v.verdict, criteria: v.criteria.map(toContractCriterion),
    engineVersion: `${v.engineVersion}+tables.${v.tablesVersion}`, computedAt: v.evaluatedAt,
  };
}
export const fitReasonOf = (code: string): FitReason => {
  const [kind, rest = ""] = code.split(":");
  if (kind === "field") return { kind: "field", text: `Your degree field is ${rest === "same" ? "an accepted field" : "related to the accepted fields"}.` };
  if (kind === "interest") return { kind: "interest", text: `Matches your interest: ${rest}.` };
  if (kind === "cost") return { kind: "budget", text: rest === "free" ? "No tuition fee for you." : "Within your budget." };
  return { kind: "other", text: kind === "intake" ? `Starts in your target intake (${rest}).` : code };
};
