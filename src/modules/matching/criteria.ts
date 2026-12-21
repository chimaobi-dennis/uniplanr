import { bestRelation, relationScore } from "./data/fields";
import { isEuEeaCh } from "./data/countries";
import { GRADE_SCALES, meetsSameScale, normalizeGrade } from "./data/grades";
import { LEAD_DAYS, toIeltsEquivalent } from "./data/language";
import { TABLES_VERSION } from "./data/version";
import { addMonths, dateEnd, dayMs, ms } from "./dates";
import type {
  CriterionKey, CriterionResult, CriterionStatus, DegreeLevel, Detail, GradeScaleId, LanguageTest,
  NormalizedEdition, NormalizedProfile, ReasonCode, Severity,
} from "./types";

type Lang = NonNullable<NormalizedEdition["requirements"]["language"]>;

const LEVEL_RANK: Record<DegreeLevel, number> = { upper_secondary: 0, bachelor: 1, master: 2, phd: 3 };

export function res(
  key: CriterionKey, severity: Severity, status: CriterionStatus, reason: ReasonCode,
  detail: Detail = {}, remediable = false, usedTables = false,
): CriterionResult {
  const r: CriterionResult = { key, severity, status, reason, remediable, detail };
  if (usedTables) r.tablesVersion = TABLES_VERSION;
  return r;
}

export interface Ctx { now: number }

/* ------------------------------ degree level -------------------------------- */
export function degreeLevel(p: NormalizedProfile, e: NormalizedEdition): CriterionResult {
  const need = e.requirements.degreeLevel, have = p.degree.level;
  const detail: Detail = { required: need, actual: have, status: p.degree.status };
  if (LEVEL_RANK[have] < LEVEL_RANK[need]) return res("degree_level", "mandatory", "unmet", "level_too_low", detail);
  if (p.degree.status === "completed") return res("degree_level", "mandatory", "met", "ok", detail);
  const exp = p.degree.expectedCompletion;
  if (!exp) return res("degree_level", "mandatory", "unverified", "profile_missing", { ...detail, missing: "expectedCompletion" });
  const limit = e.documentsDeadline ? ms(e.documentsDeadline.instant) : e.startDate ? dateEnd(e.startDate) : e.deadline ? ms(e.deadline.instant) : Infinity;
  const ok = dateEnd(exp) <= limit;
  return res("degree_level", "mandatory", "unmet", "degree_in_progress", { ...detail, expectedCompletion: exp }, ok);
}

/* ------------------------------ field --------------------------------------- */
export function field(p: NormalizedProfile, e: NormalizedEdition): CriterionResult {
  const r = e.requirements;
  if (r.unknown?.includes("acceptedFields")) return res("field", "mandatory", "unverified", "requirement_unknown");
  if (!r.acceptedFields || r.acceptedFields.fields.length === 0) return res("field", "mandatory", "met", "ok_not_required");
  if (p.degree.fieldKey === "unknown") return res("field", "mandatory", "unverified", "profile_missing", { missing: "degree.field" });
  const rel = bestRelation(p.degree.fieldKey, r.acceptedFields.fields);
  const detail: Detail = { actual: p.degree.fieldKey, accepted: r.acceptedFields.fields.join(","), relation: rel };
  if (rel === "same") return res("field", "mandatory", "met", "ok", detail);
  if (rel === "close") return res("field", "mandatory", "unverified", "field_related_only", detail, false, true);
  return res("field", "mandatory", "unmet", "field_not_accepted", detail, false, true);
}

/* ------------------------------ grade --------------------------------------- */
export function grade(p: NormalizedProfile, e: NormalizedEdition): CriterionResult {
  const r = e.requirements;
  if (r.unknown?.includes("minGrade")) return res("grade", "recommended", "unverified", "requirement_unknown");
  const g = r.minGrade;
  if (!g) return res("grade", "recommended", "met", "ok_not_required");
  const sev: Severity = g.mandatory ? "mandatory" : "recommended";
  if (!p.grade) return res("grade", sev, "unverified", "profile_missing", { required: g.value, scale: g.scale });
  if (p.grade.scale === g.scale) {
    const ok = meetsSameScale(g.scale, p.grade.value, g.value);
    return res("grade", sev, ok ? "met" : "unmet", ok ? "ok" : "below_minimum", { required: g.value, actual: p.grade.value, scale: g.scale });
  }
  const a = normalizeGrade(p.grade.scale, p.grade.value), b = normalizeGrade(g.scale, g.value);
  return res("grade", sev, "unverified", "scale_mismatch_unverified", {
    required: g.value, requiredScale: g.scale, actual: p.grade.value, actualScale: p.grade.scale,
    normalizedActual: Math.round(a * 1000) / 1000, normalizedRequired: Math.round(b * 1000) / 1000,
    scalesVerified: GRADE_SCALES[p.grade.scale].verified && GRADE_SCALES[g.scale].verified,
  }, false, true);
}

/* ------------------------------ language ------------------------------------ */
function subOk(min: number | undefined, have: number | undefined): boolean | null {
  if (min === undefined) return true;
  if (have === undefined) return null;
  return have >= min;
}

export function language(p: NormalizedProfile, e: NormalizedEdition, ctx: Ctx): CriterionResult {
  const r0 = languageCore(p, e, ctx);
  const notes = e.requirements.language?.exemptionNotes ?? [];
  if (r0.status === "unmet" && notes.length > 0) return { ...r0, status: "unverified", reason: "exemption_unconfirmed", remediable: false };
  return r0;
}

function languageCore(p: NormalizedProfile, e: NormalizedEdition, ctx: Ctx): CriterionResult {
  const r = e.requirements;
  if (r.unknown?.includes("language")) return res("language", "mandatory", "unverified", "requirement_unknown");
  const L: Lang | undefined = r.language;
  if (!L || L.tests.length === 0) return res("language", "mandatory", "met", "ok_not_required");
  if ((L.exemptNationalities ?? []).includes(p.nationality)) return res("language", "mandatory", "met", "ok_exempt", { basis: "nationality" });
  const dc = p.degree.institutionCountry;
  if (dc && (L.exemptDegreeCountries ?? []).includes(dc)) return res("language", "mandatory", "met", "ok_exempt", { basis: "degree_country" });
  if (L.exemptEnglishMediumDegree && p.degree.englishMedium) return res("language", "mandatory", "met", "ok_exempt", { basis: "english_medium_degree" });

  const dl = e.documentsDeadline ?? e.deadline;
  const deadline = dl ? ms(dl.instant) : Infinity;
  const maxAge = L.maxTestAgeMonths ?? 24;
  const valid = p.languageTests.filter((t) => !t.takenOn || addMonths(t.takenOn, maxAge) >= deadline);
  const expiredOnly = p.languageTests.length > 0 && valid.length === 0;

  let best: CriterionResult | null = null;
  const rank = (c: CriterionResult) => (c.status === "met" ? 3 : c.status === "unverified" ? 2 : 1);
  const consider = (c: CriterionResult) => { if (!best || rank(c) > rank(best)) best = c; };

  const cheapest = Math.min(...L.tests.map((t) => toIeltsEquivalent(t.test, t.minOverall) ?? Infinity));
  const noDate = (t: { takenOn?: string }) => !t.takenOn;
  for (const t of valid) {
    const req = L.tests.find((x) => x.test === t.test);
    if (req) {
      const sub = subOk(req.minSubscore, t.subscoreMin);
      const base = { test: t.test, required: req.minOverall, actual: t.overall, requiredSub: req.minSubscore ?? null, actualSub: t.subscoreMin ?? null };
      if (t.overall < req.minOverall || sub === false) consider(res("language", "mandatory", "unmet", "test_below_minimum", base));
      else if (sub === null) consider(res("language", "mandatory", "unverified", "profile_missing", { ...base, missing: "subscoreMin" }));
      else if (noDate(t)) consider(res("language", "mandatory", "unverified", "profile_missing", { ...base, missing: "takenOn" }));
      else consider(res("language", "mandatory", "met", "ok", base));
    } else {
      const eq = toIeltsEquivalent(t.test, t.overall);
      consider(res("language", "mandatory", "unverified", "conversion_unverified", {
        test: t.test, actual: t.overall, ieltsEquivalent: eq, requiredIeltsEquivalent: Number.isFinite(cheapest) ? cheapest : null,
      }, false, true));
    }
  }
  if (best && (best as CriterionResult).status !== "unmet") return best;

  // No usable passing test: can one still be obtained before the deadline?
  const lead = Math.min(...L.tests.map((t) => LEAD_DAYS[t.test]));
  const planned = p.plannedTests.filter((t) => L.tests.some((x) => x.test === t.test) && dateEnd(t.plannedOn) >= ctx.now && dateEnd(t.plannedOn) <= deadline - 7 * dayMs);
  const detail: Detail = {
    daysLeft: Number.isFinite(deadline) ? Math.floor((deadline - ctx.now) / dayMs) : null, leadDays: lead,
    required: L.tests.map((t) => `${t.test}:${t.minOverall}`).join(","),
    hadTest: p.languageTests.length > 0, hadExpiredTestOnly: expiredOnly,
    ...(best ? (best as CriterionResult).detail : {}),
  };
  if (planned.length > 0) return res("language", "mandatory", "unmet", "test_planned", { ...detail, plannedOn: planned[0].plannedOn }, true, true);
  if (ctx.now + lead * dayMs <= deadline) return res("language", "mandatory", "unmet", "can_obtain_before_deadline", detail, true, true);
  return res("language", "mandatory", "unmet", "too_late_to_obtain", detail, false, true);
}

/* ------------------------------ prerequisites ------------------------------- */
export function prerequisites(p: NormalizedProfile, e: NormalizedEdition): CriterionResult[] {
  const r = e.requirements;
  const out: CriterionResult[] = [];
  if (r.unknown?.includes("prerequisiteCredits")) {
    out.push(res("requirement_unknown:prerequisiteCredits", "mandatory", "unverified", "requirement_unknown"));
    return out;
  }
  for (const q of r.prerequisiteCredits ?? []) {
    const sev: Severity = q.mandatory === false ? "recommended" : "mandatory";
    const key = `prerequisite:${q.area}` as CriterionKey;
    if (!p.completedCredits) { out.push(res(key, sev, "unverified", "profile_missing", { required: q.credits, area: q.area })); continue; }
    const have = p.completedCredits.filter((c) => c.area === q.area).reduce((s, c) => s + c.credits, 0);
    const detail: Detail = { required: q.credits, actual: have, area: q.area };
    out.push(have >= q.credits ? res(key, sev, "met", "ok", detail) : res(key, sev, "unmet", "below_minimum", detail, p.degree.status === "in_progress"));
  }
  return out;
}

/* ------------------------------ work experience ----------------------------- */
export function workExperience(p: NormalizedProfile, e: NormalizedEdition): CriterionResult | null {
  const r = e.requirements;
  if (r.unknown?.includes("workExperience")) return res("work_experience", "recommended", "unverified", "requirement_unknown");
  const w = r.workExperienceMonths;
  if (!w) return null;
  const sev: Severity = w.mandatory ? "mandatory" : "recommended";
  if (p.workExperienceMonths === undefined) return res("work_experience", sev, "unverified", "profile_missing", { required: w.min });
  const ok = p.workExperienceMonths >= w.min;
  if (!ok && p.workExperienceMonthsMax !== undefined && p.workExperienceMonthsMax >= w.min)
    return res("work_experience", sev, "unverified", "profile_missing", { required: w.min, actualMin: p.workExperienceMonths, actualMax: p.workExperienceMonthsMax });
  return res("work_experience", sev, ok ? "met" : "unmet", ok ? "ok" : "below_minimum", { required: w.min, actual: p.workExperienceMonths });
}

/* ------------------------------ deadline ------------------------------------ */
export function deadline(e: NormalizedEdition, ctx: Ctx): CriterionResult {
  if (!e.deadline) return res("deadline", "mandatory", "unverified", "requirement_unknown", { status: e.status });
  const d = ms(e.deadline.instant);
  const detail: Detail = { deadline: e.deadline.instant, tz: e.deadline.ianaTimeZone, status: e.status };
  if (e.status === "closed" || e.status === "archived") return res("deadline", "mandatory", "unmet", "edition_not_open", detail);
  if (ctx.now > d) return res("deadline", "mandatory", "unmet", "deadline_passed", detail);
  return res("deadline", "mandatory", "met", "ok", { ...detail, daysLeft: Math.floor((d - ctx.now) / dayMs) });
}

/* ------------------------------ budget / documents (info only) -------------- */
export function annualCost(p: NormalizedProfile, e: NormalizedEdition): number | null {
  const t = e.tuition;
  if (!t) return null;
  if ((t.euEeaExempt ?? true) && isEuEeaCh(p.nationality)) return 0;
  return t.annualSek ?? null;
}
export function budget(p: NormalizedProfile, e: NormalizedEdition): CriterionResult {
  if (p.budgetSekPerYear === undefined) return res("budget", "info", "unverified", "profile_missing");
  const cost = annualCost(p, e);
  if (cost === null) return res("budget", "info", "unverified", "requirement_unknown");
  const ok = cost <= p.budgetSekPerYear;
  return res("budget", "info", ok ? "met" : "unmet", ok ? "ok" : "over_budget", { annualCost: cost, budget: p.budgetSekPerYear });
}
export function documents(p: NormalizedProfile, e: NormalizedEdition): CriterionResult | null {
  const need = e.requirements.documents;
  if (!need || need.length === 0 || !p.documentsReady) return null;
  const missing = need.filter((d) => !p.documentsReady!.includes(d));
  return res("documents", "info", missing.length ? "unverified" : "met", missing.length ? "missing_documents" : "ok", { missing: missing.join(",") });
}

export { relationScore };
export type { GradeScaleId, LanguageTest };
