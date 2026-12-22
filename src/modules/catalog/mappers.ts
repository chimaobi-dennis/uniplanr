/**
 * Contract <-> Prisma row mappers for the catalogue (schema v2). Pure functions, no I/O.
 * Documented lossy spots (see docs/workstreams/status/WS-J2.md):
 *  - tuition is stored as whole-currency decimals; contracts use minor units (x100). Zero-decimal currencies would need a per-currency exponent.
 *  - Scholarship.kind has no column: it is carried by `scope` (si->list, university->university, external->criteria).
 *  - Scholarship.funderMission has no column: it rides on the scholarship editions' fieldMeta until WS-A adds one.
 *  - contract degree levels secondary/phd map to DB other/doctoral.
 */
import type { AdmissionPeriod, Program, ProgramEdition, Scholarship, ScholarshipEdition, ScholarshipProgramLink, University } from "@/contracts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
export const uuidOrNull = (v: string | undefined | null): string | null => (isUuid(v) ? v : null);
export const uuidOrUndef = (v: string | undefined | null): string | undefined => (isUuid(v) ? v : undefined);

const num = (d: unknown): number | undefined => (d == null ? undefined : Number(String(d)));
const iso = (d: Date | null | undefined): string | undefined => (d ? d.toISOString() : undefined);
const date = (s: string | undefined | null): Date | null => (s ? new Date(s) : null);
const minor = (d: unknown): number | undefined => { const n = num(d); return n === undefined ? undefined : Math.round(n * 100); };
const whole = (m: number | undefined): number | null => (m === undefined ? null : m / 100);
export const j = (v: unknown): never => v as never;
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});

// ───────── universities
export interface UniversityRow { id: string; slug: string; name: string; universityCode: string | null; countryCode: string; timezone: string; websiteUrl: string | null; ranking: number | null; partnership: boolean; status: "active" | "inactive"; city?: { name: string } | null }
export function universityFromDb(r: UniversityRow): University {
  return {
    id: r.id, name: r.name, slug: r.slug, universityCode: r.universityCode ?? undefined, country: r.countryCode, city: r.city?.name,
    website: r.websiteUrl ?? undefined, timeZone: r.timezone, partnership: r.partnership, ranking: r.ranking ?? undefined, status: r.status,
  };
}

// ───────── programmes
const LEVEL_TO_DB = { secondary: "other", bachelor: "bachelor", master: "master", phd: "doctoral", other: "other" } as const;
const LEVEL_FROM_DB = { bachelor: "bachelor", master: "master", doctoral: "phd", other: "other" } as const;
export interface ProgramRow { id: string; slug: string; universityId: string; name: string; level: keyof typeof LEVEL_FROM_DB; fields: string[]; language: string; studyPace: string | null; credits: number | null; durationMonths: number | null; keywords: string[]; editorial: unknown; discontinuedAt: Date | null }
export function programFromDb(r: ProgramRow): Program {
  const ed = obj(r.editorial);
  const { courses, ...copy } = ed;
  return {
    id: r.id, slug: r.slug, universityId: r.universityId, name: r.name, level: LEVEL_FROM_DB[r.level], field: r.fields[0] ?? "other", language: r.language,
    credits: r.credits ?? undefined, durationMonths: r.durationMonths ?? undefined,
    studyPace: r.studyPace === "full_time" || r.studyPace === "part_time" ? r.studyPace : undefined,
    keywords: r.keywords, courses: Array.isArray(courses) ? (courses as string[]) : undefined,
    editorial: Object.keys(copy).length ? (copy as Program["editorial"]) : undefined,
    status: r.discontinuedAt ? "discontinued" : "active",
  };
}
export function programToDb(p: Program) {
  const editorial = { ...(p.editorial ?? {}), ...(p.courses ? { courses: p.courses } : {}) };
  return {
    slug: p.slug, universityId: p.universityId, name: p.name,
    normalisedName: p.name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim(),
    level: LEVEL_TO_DB[p.level], fields: [p.field], language: p.language, studyPace: p.studyPace ?? null, credits: p.credits ?? null,
    durationMonths: p.durationMonths ?? null, keywords: p.keywords, editorial: j(Object.keys(editorial).length ? editorial : null),
  };
}

// ───────── editions
export interface EditionRow {
  id: string; programId: string; admissionPeriodId: string | null; programCode: string | null; academicYear: number; intakeTerm: string; status: ProgramEdition["status"];
  reviewStatus: "draft" | "in_review" | "published"; deadlineTz: string; applicationDeadline: Date | null; documentsDeadline: Date | null; deadlineRounds: unknown;
  startDate: Date | null; tuitionCurrency: string | null; tuitionTotal: unknown; tuitionFirstInstalment: unknown; applicationFee: unknown; requirements: unknown; portal: unknown;
  linkHealth: string; linkCheckedAt: Date | null; siEligible: boolean | null; fieldMeta: unknown; needsVerification: string[]; verifiedAt: Date | null; verifiedBy: string | null;
  submittedBy: string | null; submittedAt: Date | null; reviewedBy: string | null; reviewedAt: Date | null; reviewNote: string | null;
  programSources?: { id: string; kind: string; url: string; contentHash: string | null; fetchedAt: Date | null }[];
}
/** Requirements are a JSON column written by humans, importers and seeds: guarantee the shape the pages rely on. */
function normaliseRequirements(raw: Record<string, unknown>): ProgramEdition["requirements"] {
  const r: Record<string, unknown> = { ...EMPTY_REQ, ...raw };
  for (const k of ["languages", "prerequisites", "documents", "selectionCriteria", "otherNotes"]) if (!Array.isArray(r[k])) r[k] = [];
  const d = r.degree;
  if (d && typeof d === "object") r.degree = { ...(d as object), acceptedFields: Array.isArray((d as { acceptedFields?: unknown }).acceptedFields) ? (d as { acceptedFields: unknown[] }).acceptedFields : [] };
  else delete r.degree;
  return r as ProgramEdition["requirements"];
}

const EMPTY_REQ = { languages: [], prerequisites: [], documents: [], selectionCriteria: [], otherNotes: [] };
export function editionFromDb(r: EditionRow): ProgramEdition {
  const meta = obj(r.fieldMeta);
  const tmeta = obj(meta.tuition);
  const cur = (k: string) => (tmeta[k] as string | undefined) ?? r.tuitionCurrency ?? "SEK";
  const money = (d: unknown, k: string) => { const m = minor(d); return m === undefined ? undefined : { amountMinor: m, currency: cur(k) }; };
  const stored = obj(r.deadlineRounds);
  const deadlines = { ...stored } as ProgramEdition["deadlines"];
  if (!deadlines.application && r.applicationDeadline) deadlines.application = { at: r.applicationDeadline.toISOString(), timeZone: r.deadlineTz };
  if (!deadlines.documents && r.documentsDeadline) deadlines.documents = { at: r.documentsDeadline.toISOString(), timeZone: r.deadlineTz };
  const portal = obj(r.portal);
  const quotes = obj(meta.sourceQuotes);
  return {
    id: r.id, programId: r.programId, programCode: r.programCode ?? String(portal.programCode ?? ""), academicYear: r.academicYear,
    startDate: r.startDate ? r.startDate.toISOString().slice(0, 10) : undefined,
    intakeTerm: r.intakeTerm === "spring" ? "spring" : "autumn", admissionPeriodId: r.admissionPeriodId ?? "",
    status: r.status, reviewStatus: r.reviewStatus, deadlines,
    tuition: {
      applicationFee: money(r.applicationFee, "applicationFeeCurrency"), tuitionTotal: money(r.tuitionTotal, "tuitionTotalCurrency"),
      tuitionFirstInstalment: money(r.tuitionFirstInstalment, "instalmentCurrency"), euFree: tmeta.euFree === undefined ? true : Boolean(tmeta.euFree),
      provenance: tmeta.provenance as never,
    },
    requirements: normaliseRequirements(obj(r.requirements)),
    portal: {
      system: "universityadmissions", periodCode: String(portal.periodCode ?? ""), periodId: String(portal.periodId ?? ""),
      programCode: String(portal.programCode ?? r.programCode ?? ""), linkHealth: r.linkHealth === "ok" ? "ok" : r.linkHealth === "unchecked" ? "unchecked" : "broken",
      linkCheckedAt: iso(r.linkCheckedAt),
    },
    sources: (r.programSources ?? []).map((s) => ({
      id: s.id, kind: (["university_page", "admissions_portal", "csv", "manual"].includes(s.kind) ? s.kind : "manual") as "manual",
      source: { url: s.url, contentHash: s.contentHash ?? undefined, fetchedAt: iso(s.fetchedAt), quote: quotes[s.id] as string | undefined },
    })),
    siEligible: r.siEligible ?? undefined, verifiedAt: iso(r.verifiedAt), verifiedBy: r.verifiedBy ?? undefined, needsVerification: r.needsVerification,
  };
}
export function editionToDb(e: ProgramEdition, submittedByRaw?: string) {
  const t = e.tuition;
  const meta = {
    tuition: {
      euFree: t.euFree, provenance: t.provenance, applicationFeeCurrency: t.applicationFee?.currency, tuitionTotalCurrency: t.tuitionTotal?.currency, instalmentCurrency: t.tuitionFirstInstalment?.currency,
    },
    sourceQuotes: Object.fromEntries(e.sources.filter((s) => s.source.quote).map((s) => [s.id, s.source.quote])),
    ...(submittedByRaw ? { submittedByRaw } : {}),
  };
  return {
    programId: e.programId, admissionPeriodId: uuidOrNull(e.admissionPeriodId), programCode: e.programCode || null, academicYear: e.academicYear,
    intakeTerm: e.intakeTerm, status: e.status, deadlineTz: e.deadlines.application?.timeZone ?? e.deadlines.documents?.timeZone ?? "Europe/Stockholm",
    applicationDeadline: date(e.deadlines.application?.at), documentsDeadline: date(e.deadlines.documents?.at), deadlineRounds: j(e.deadlines),
    startDate: e.startDate ? new Date(e.startDate) : null,
    tuitionCurrency: t.tuitionTotal?.currency ?? t.applicationFee?.currency ?? t.tuitionFirstInstalment?.currency ?? null,
    tuitionTotal: whole(t.tuitionTotal?.amountMinor), tuitionFirstInstalment: whole(t.tuitionFirstInstalment?.amountMinor), applicationFee: whole(t.applicationFee?.amountMinor),
    requirements: j(e.requirements), portal: j({ system: e.portal.system, periodCode: e.portal.periodCode, periodId: e.portal.periodId, programCode: e.portal.programCode }),
    linkHealth: e.portal.linkHealth, linkCheckedAt: date(e.portal.linkCheckedAt), siEligible: e.siEligible ?? null, fieldMeta: j(meta),
    needsVerification: e.needsVerification, verifiedAt: date(e.verifiedAt), verifiedBy: uuidOrNull(e.verifiedBy),
  };
}
export function submissionFromDb(r: Pick<EditionRow, "submittedBy" | "submittedAt" | "reviewedBy" | "reviewedAt" | "reviewNote" | "fieldMeta">) {
  return {
    submittedBy: r.submittedBy ?? (obj(r.fieldMeta).submittedByRaw as string | undefined), submittedAt: iso(r.submittedAt),
    reviewedBy: r.reviewedBy ?? undefined, reviewedAt: iso(r.reviewedAt), reviewNote: r.reviewNote ?? undefined,
  };
}

// ───────── admission periods
export interface PeriodRow { id: string; portalPeriodId: string; portalCode: string; label: string; term: string; academicYear: number; status: "upcoming" | "open" | "closed"; opensAt: Date | null; closesAt: Date | null }
export const periodFromDb = (r: PeriodRow): AdmissionPeriod => ({
  id: r.id, portalPeriodId: r.portalPeriodId, portalPeriodCode: r.portalCode, label: r.label, term: r.term === "spring" ? "spring" : "autumn",
  year: r.academicYear, status: r.status, opensAt: iso(r.opensAt), closesAt: iso(r.closesAt),
});
export const periodToDb = (p: AdmissionPeriod) => ({
  portalPeriodId: p.portalPeriodId, portalCode: p.portalPeriodCode, label: p.label, term: p.term, academicYear: p.year, status: p.status, opensAt: date(p.opensAt), closesAt: date(p.closesAt),
});

// ───────── scholarships
const KIND_TO_SCOPE = { si: "list", university: "university", external: "criteria" } as const;
export interface ScholarshipRow { id: string; slug: string; name: string; funder: string | null; scope: "list" | "university" | "all" | "criteria"; universityId: string | null; ownerId: string | null; scholarshipEditions?: { fieldMeta: unknown }[] }
export function scholarshipFromDb(r: ScholarshipRow): Scholarship {
  const mission = (r.scholarshipEditions ?? []).map((e) => obj(e.fieldMeta).funderMission).find((m) => typeof m === "string") as string | undefined;
  return { id: r.id, slug: r.slug, name: r.name, funder: r.funder ?? "", kind: r.scope === "list" ? "si" : r.scope === "university" ? "university" : "external", universityId: r.universityId ?? undefined, ownerId: r.ownerId ?? undefined, funderMission: mission };
}
export const scholarshipToDb = (s: Scholarship) => ({ slug: s.slug, name: s.name, funder: s.funder || null, scope: KIND_TO_SCOPE[s.kind], universityId: uuidOrNull(s.universityId), ownerId: uuidOrNull(s.ownerId) });

export interface ScholarshipEditionRow {
  id: string; scholarshipId: string; cycleYear: number; label: string | null; status: string; reviewStatus: "draft" | "in_review" | "published"; award: unknown; eligibility: unknown;
  fieldMeta: unknown; needsVerification: string[]; verifiedAt: Date | null;
  scholarshipRequirement?: { applicationMode: string; applyUrl: string | null; needsPortalAccount: boolean | null; documents: unknown; essayPrompts: unknown; references: unknown; selectionCriteria: unknown; deadlines: unknown; renewal: unknown; unknownFields: string[] } | null;
  scholarshipSources?: { url: string | null; quote: string | null; contentHash: string | null; fetchedAt: Date | null; storagePath: string | null }[];
}
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
export function scholarshipEditionFromDb(r: ScholarshipEditionRow): ScholarshipEdition {
  const q = r.scholarshipRequirement;
  const requirements = {
    applicationMode: (q?.applicationMode ?? "unknown") as "unknown", applyUrl: q?.applyUrl ?? undefined, needsAccount: q?.needsPortalAccount ?? undefined,
    eligibility: arr(r.eligibility), documents: arr(q?.documents), essayPrompts: arr(q?.essayPrompts), references: q?.references ? (q.references as never) : undefined,
    selectionCriteria: arr(q?.selectionCriteria), deadlines: { relationToAdmission: "unknown", ...obj(q?.deadlines) }, award: r.award ? (r.award as never) : undefined,
    renewal: q?.renewal ? (q.renewal as never) : undefined, unknownFields: q?.unknownFields ?? [],
  } as ScholarshipEdition["requirements"];
  return {
    id: r.id, scholarshipId: r.scholarshipId, cycle: r.cycleYear, amountText: r.label ?? undefined, requirements,
    sources: (r.scholarshipSources ?? []).filter((s) => s.url).map((s) => ({ url: s.url as string, quote: s.quote ?? undefined, contentHash: s.contentHash ?? undefined, fetchedAt: iso(s.fetchedAt) })),
    reviewStatus: r.status === "archived" ? "archived" : r.reviewStatus, needsVerification: r.needsVerification, lastVerified: iso(r.verifiedAt),
  };
}
export function scholarshipEditionToDb(e: ScholarshipEdition, funderMission?: string) {
  const d = e.requirements.deadlines;
  return {
    cycleYear: e.cycle, label: e.amountText ?? null, deadlineTz: d.submission?.timeZone ?? "Europe/Stockholm", applicationDeadline: date(d.submission?.at),
    notificationDate: date(d.notification?.at), acceptanceDeadline: date(d.acceptance?.at), award: j(e.requirements.award ?? null), eligibility: j(e.requirements.eligibility),
    needsVerification: e.needsVerification, fieldMeta: j(funderMission ? { funderMission } : {}),
  };
}
export function requirementToDb(e: ScholarshipEdition) {
  const r = e.requirements;
  return {
    applicationMode: r.applicationMode, applyUrl: r.applyUrl ?? null, needsPortalAccount: r.needsAccount ?? null, documents: j(r.documents), essayPrompts: j(r.essayPrompts),
    references: j(r.references ?? null), selectionCriteria: j(r.selectionCriteria), deadlines: j(r.deadlines), renewal: j(r.renewal ?? null), unknownFields: r.unknownFields,
  };
}

const SCOPE_TO_LINK = { list: "si_pdf", university: "programme_page", all: "bulk", criteria: "criteria" } as const;
const LINK_TO_SCOPE: Record<string, ScholarshipProgramLink["scope"]> = { si_pdf: "list", programme_page: "university", bulk: "all", criteria: "criteria", manual: "list", legacy_import: "list" };
export const linkSourceToDb = (scope: ScholarshipProgramLink["scope"]) => SCOPE_TO_LINK[scope];
export const linkScopeFromDb = (s: string): ScholarshipProgramLink["scope"] => LINK_TO_SCOPE[s] ?? "list";
