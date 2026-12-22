import { ScholarshipRequirementsSchema, type Scholarship, type ScholarshipEdition, type SourceRef, type StepTemplate, type Track } from "@/contracts";
import { resolveTemplates, scholarshipSubplan, type ResolvedStep, type ScholarshipRequirements } from "@/modules/guides";

/** Contract requirements (what ingestion extracts) -> the sub-plan generator's input. Nothing is invented: absent stays absent. */
export function toSubplanRequirements(sc: Pick<Scholarship, "name">, ed: Pick<ScholarshipEdition, "id" | "requirements" | "sources">): ScholarshipRequirements {
  const r = ed.requirements;
  return {
    /* the runtime keys a student's plan by the scholarship EDITION id (guides/real.ts), so scoped templates target it */ scholarshipId: ed.id, name: sc.name, applicationMode: r.applicationMode, applyUrl: r.applyUrl, sourceUrl: ed.sources[0]?.url,
    documents: r.documents.map((d, i) => ({ id: `${d.type}-${i + 1}`, documentType: d.type, required: d.required, templateUrl: d.templateUrl, wordLimit: d.wordLimit })),
    essayPrompts: r.essayPrompts.map((e) => ({ id: e.id, prompt: e.prompt, wordLimit: e.wordLimit })),
    references: r.references ? { count: r.references.count } : undefined,
    deadline: r.deadlines.submission,
    afterAdmission: r.deadlines.relationToAdmission === "after_admission_offer",
  };
}

export interface PlanGap { code: "no_deadline" | "no_documents" | "no_source" | "no_apply_link" | "unknown_mode"; message: string }
/** Gaps that make the generated plan empty or wrong. Shown before a scholarship item is approved. */
export function planGaps(ed: Pick<ScholarshipEdition, "requirements" | "sources">): PlanGap[] {
  const r = ed.requirements, gaps: PlanGap[] = [];
  const auto = r.applicationMode === "automatic_with_admission";
  if (r.applicationMode === "unknown") gaps.push({ code: "unknown_mode", message: "Application mode unknown: students get a single 'check the official page' step at best." });
  if (!auto && !r.deadlines.submission && r.deadlines.relationToAdmission !== "after_admission_offer") gaps.push({ code: "no_deadline", message: "No submission deadline: steps have no due dates and cannot be ordered or reminded." });
  if (!auto && r.documents.length === 0 && r.essayPrompts.length === 0) gaps.push({ code: "no_documents", message: "No document list or essay prompt: the plan has only an 'Apply' step." });
  if (!auto && !r.applyUrl) gaps.push({ code: "no_apply_link", message: "No apply link: the Apply step shows 'not verified yet'." });
  if (ed.sources.length === 0) gaps.push({ code: "no_source", message: "No source link: steps cannot cite where the requirement came from." });
  return gaps;
}

export interface PlanRow { step: ResolvedStep; source: "generated" | "template"; tag: string }
export interface PlanPreview { rows: PlanRow[]; gaps: PlanGap[]; issues: string[] }

/**
 * Run the REAL resolver for one scholarship: generated sub-plan (from its requirements) + stored Scholarships-track templates
 * applying on top (global, country, scholarship scope; most specific wins). Every feature is granted: this is staff preview.
 */
export function previewScholarshipPlan(i: { scholarship: Pick<Scholarship, "name">; edition: Pick<ScholarshipEdition, "id" | "requirements" | "sources">; templates: StepTemplate[]; tracks: Track[]; now?: string; country?: string }): PlanPreview {
  const req = toSubplanRequirements(i.scholarship, i.edition);
  const generated = scholarshipSubplan(req, { id: `gen-${i.edition.id}` });
  const genIds = new Set(generated.map((g) => g.id));
  const features: Record<string, boolean> = {};
  for (const t of i.tracks) if (t.gating.entitlement) features[t.gating.entitlement] = true;
  for (const t of [...i.templates, ...generated]) if (t.gating.entitlement) features[t.gating.entitlement] = true;
  const res = resolveTemplates({
    templates: [...generated, ...i.templates], tracks: i.tracks, now: i.now ?? new Date().toISOString(), destinationId: i.country,
    editions: [], scholarships: [{ scholarshipId: i.edition.id, deadlines: req.deadline ? { submission: req.deadline } : {} }], facts: {}, features,
  });
  const rows = res.steps.filter((s) => s.trackKey === "scholarships").map((step): PlanRow => {
    const generatedRow = genIds.has(step.template.id);
    const sc = step.template.scope;
    return { step, source: generatedRow ? "generated" : "template", tag: generatedRow ? "Generated from requirements" : `Template · ${sc.level === "destination" ? `country ${sc.country ?? ""}` : sc.level} · ${sc.mode}` };
  });
  return { rows, gaps: planGaps(i.edition), issues: res.issues };
}

/**
 * Review-queue item -> the plan it would produce once approved. Tolerant of the proposal shape (requirements may sit at the top
 * level, under `requirements`, or under `edition.requirements`). Returns null when the item is not a scholarship record.
 */
export function planFromProposal(i: { kind: string; subjectType: string; subjectLabel: string; proposed: unknown; evidence: SourceRef[]; templates: StepTemplate[]; tracks: Track[] }): (PlanPreview & { name: string; parsed: boolean }) | null {
  const isSch = i.kind === "scholarship_draft" || i.subjectType === "scholarship" || i.subjectType === "scholarship_edition";
  if (!isSch) return null;
  const p = (i.proposed ?? {}) as Record<string, unknown>;
  const ed = (p.edition ?? {}) as Record<string, unknown>;
  const raw = p.requirements ?? ed.requirements ?? p;
  const sourcesRaw = (Array.isArray(p.sources) ? p.sources : Array.isArray(ed.sources) ? ed.sources : []) as SourceRef[];
  const sources = sourcesRaw.length ? sourcesRaw : i.evidence;
  const parsed = ScholarshipRequirementsSchema.safeParse(raw);
  const name = typeof p.name === "string" ? p.name : i.subjectLabel;
  if (!parsed.success) {
    return { name, parsed: false, rows: [], issues: [], gaps: [{ code: "unknown_mode", message: "The extracted values do not read as scholarship requirements yet: fix the JSON before approving, or the student plan will be empty." }, ...(sources.length ? [] : [{ code: "no_source" as const, message: "No source link: steps cannot cite where the requirement came from." }])] };
  }
  const edition = { id: String(ed.id ?? "preview"), requirements: parsed.data, sources };
  return { ...previewScholarshipPlan({ scholarship: { name }, edition, templates: i.templates, tracks: i.tracks }), name, parsed: true };
}
