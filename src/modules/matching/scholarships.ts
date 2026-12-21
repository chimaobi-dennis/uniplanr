import * as C from "./criteria";
import { rollup } from "./eligibility";
import { bestRelation } from "./data/fields";
import { ms } from "./dates";
import {
  ScholarshipEditionSchema,
  type CriterionResult, type NormalizedEdition, type NormalizedProfile, type NormalizedScholarship,
  type ScholarshipEdition, type ScholarshipMatch, type ScholarshipResult, type Verdict,
} from "./types";

export function normalizeScholarship(s: ScholarshipEdition): NormalizedScholarship { return ScholarshipEditionSchema.parse(s); }

/** Typed-criteria evaluation only (the programme link is checked by the caller). */
export function evaluateScholarshipCriteria(p: NormalizedProfile, s: NormalizedScholarship, now: number): CriterionResult[] {
  const c = s.criteria, u = c.unknown ?? [], out: CriterionResult[] = [];
  const M = "mandatory" as const;
  if (u.includes("nationalities")) out.push(C.res("requirement_unknown:nationalities", M, "unverified", "requirement_unknown"));
  else if (c.nationalities && p.nationality === "ZZ") out.push(C.res("nationality", M, "unverified", "profile_missing", { missing: "personal.nationality" }));
  else if (c.nationalities) {
    const { allow, deny } = c.nationalities;
    const ok = (!allow || allow.includes(p.nationality)) && !(deny ?? []).includes(p.nationality);
    out.push(C.res("nationality", M, ok ? "met" : "unmet", ok ? "ok" : "nationality_not_eligible", { nationality: p.nationality }));
  }
  if (u.includes("degreeLevels")) out.push(C.res("requirement_unknown:degreeLevels", M, "unverified", "requirement_unknown"));
  else if (c.degreeLevels) {
    const ok = c.degreeLevels.includes(p.degree.level);
    out.push(C.res("degree_level", M, ok ? "met" : "unmet", ok ? "ok" : "level_too_low", { actual: p.degree.level, required: c.degreeLevels.join(",") }));
  }
  const pseudo = {
    id: s.id, programId: "", programName: "", universityId: "", status: "open", fieldKeys: [], keywords: [],
    deadline: s.deadline,
    requirements: {
      degreeLevel: "bachelor",
      acceptedFields: c.fields ? { fields: c.fields, acceptRelated: false } : undefined,
      minGrade: c.minGrade ? { ...c.minGrade, mandatory: true } : undefined,
      language: c.language,
      workExperienceMonths: c.workExperienceMonths !== undefined ? { min: c.workExperienceMonths, mandatory: true } : undefined,
      unknown: u.map((x) => (x === "fields" ? "acceptedFields" : x)).filter((x) => x !== "nationalities" && x !== "degreeLevels"),
    },
  } as unknown as NormalizedEdition;
  if (c.fields || u.includes("fields")) out.push(C.field(p, pseudo));
  if (c.minGrade || u.includes("minGrade")) { const g = C.grade(p, pseudo); out.push({ ...g, severity: M }); }
  if (c.language || u.includes("language")) out.push(C.language(p, pseudo, { now }));
  const w = C.workExperience(p, pseudo); if (w) out.push({ ...w, severity: M });
  out.push(C.deadline(pseudo, { now }));
  return out;
}

export interface ProgramVerdictRef { editionId: string; verdict: Verdict }
export interface ScholarshipOptions { now?: Date; programVerdicts?: Verdict[] }

/**
 * A scholarship applies only if (1) it is published, (2) it has a published link to a programme edition the
 * student is matched to (default: eligible or likely), and (3) the student's typed criteria give
 * eligible|likely. `unclear`/`not_eligible` scholarships are never counted or listed.
 */
export function matchScholarshipsPure(
  p: NormalizedProfile, programs: readonly ProgramVerdictRef[], scholarships: readonly NormalizedScholarship[], opts: ScholarshipOptions = {},
): ScholarshipMatch[] {
  const now = (opts.now ?? new Date()).getTime();
  const allowed = new Set(opts.programVerdicts ?? ["eligible", "likely"]);
  const ok = new Set(programs.filter((x) => allowed.has(x.verdict)).map((x) => x.editionId));
  const items: ScholarshipMatch[] = [];
  for (const s of scholarships) {
    if (s.status !== "published") continue;
    const linked = [...new Set(s.links.filter((l) => l.status === "published" && ok.has(l.programEditionId)).map((l) => l.programEditionId))].sort();
    if (linked.length === 0) continue;
    const criteria = evaluateScholarshipCriteria(p, s, now);
    const verdict = rollup(criteria);
    if (verdict !== "eligible" && verdict !== "likely") continue;
    items.push({ scholarshipId: s.scholarshipId, scholarshipEditionId: s.id, name: s.name, verdict, criteria, programEditionIds: linked, deadlineInstant: s.deadline.instant });
  }
  items.sort((a, b) => ms(a.deadlineInstant) - ms(b.deadlineInstant) || (a.scholarshipEditionId < b.scholarshipEditionId ? -1 : 1));
  return items;
}

/** The only place that turns items into a teaser or a full answer: caller passes the entitlement level. */
export function toScholarshipResult(items: ScholarshipMatch[], level: "teaser" | "full"): ScholarshipResult {
  return level === "teaser" ? { kind: "teaser", count: items.length } : { kind: "full", count: items.length, items };
}
export { bestRelation };
