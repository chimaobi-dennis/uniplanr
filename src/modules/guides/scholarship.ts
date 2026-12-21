import { StepTemplateSchema, type Deadline, type StepTemplate } from "./types";

// TODO(contracts): mirrors ADMIN_PLAN §2.3b; use contracts/scholarship ScholarshipRequirements once adapters exist.
export interface ScholarshipRequirements {
  scholarshipId: string;
  name: string;
  applicationMode: "separate_application" | "automatic_with_admission" | "nomination_by_university" | "unknown";
  applyUrl?: string;
  sourceUrl?: string;
  documents: { id: string; documentType: string; label?: string; required: boolean; templateUrl?: string; wordLimit?: number }[];
  essayPrompts: { id: string; prompt: string; wordLimit?: number }[];
  references?: { count: number; note?: string };
  deadline?: Deadline;
  afterAdmission?: boolean;
}

/** Sub-plan generated from the typed record; nothing here is a hard-coded scholarship. */
export function scholarshipSubplan(req: ScholarshipRequirements, opts: { id?: string } = {}): StepTemplate[] {
  const k = (s: string) => `sch.${req.scholarshipId}.${s}`;
  const sources = req.sourceUrl ? [{ url: req.sourceUrl }] : [];
  const out: unknown[] = [];
  let order = 0;
  const rel = (days: number) => (req.deadline ? { kind: "relative_to_deadline", anchor: "scholarship_submission", offsetDays: days } : { kind: "none" });
  const add = (t: Record<string, unknown> & { key: string }) =>
    out.push({
      id: `${opts.id ?? "gen"}:${t.key}`, trackKey: "scholarships", stepType: "information", version: 1, status: "published", order: order++, sources,
      scope: { level: "scholarship", targetId: req.scholarshipId, mode: "add" }, repeat: "per_scholarship", ...t,
    });
  const para = (...p: string[]) => ({ type: "richText", paragraphs: p });

  if (req.afterAdmission || req.applicationMode === "nomination_by_university") {
    add({ key: k("check-admission"), title: `Check your admission status for ${req.name}`, completion: { kind: "manual" },
      blocks: [{ id: "b1", type: "alert", severity: "info", body: "This scholarship depends on your admission result. Confirm it before you start." }] });
  }
  const dep = out.length ? [k("check-admission")] : [];
  if (req.applicationMode === "automatic_with_admission") {
    add({ key: k("info"), title: `${req.name}: considered with your programme application`, completion: { kind: "link_opened_confirmed" },
      blocks: [{ id: "b1", ...para("You do not apply separately; check the official page for the conditions.") }, ...(req.sourceUrl ? [{ id: "b2", type: "linkList", links: [{ label: "Official page", url: req.sourceUrl }] }] : [])] });
    return out.map((t) => StepTemplateSchema.parse(t));
  }
  add({ key: k("apply"), title: `Apply for ${req.name}`, stepType: "form", dependencies: dep, completion: { kind: "manual" },
    dueDate: req.deadline ? { kind: "fixed", at: req.deadline } : { kind: "none" },
    blocks: req.applyUrl
      ? [{ id: "b1", type: "buttons", buttons: [{ label: "Open the official application", style: "primary", action: { kind: "open_url", url: req.applyUrl } }] }]
      : [{ id: "b1", type: "alert", severity: "warning", body: "Apply link not verified yet; check the funder's official page." }] });
  for (const d of req.documents) {
    add({ key: k(`doc.${d.id}`), title: `${d.label ?? d.documentType} for ${req.name}`, stepType: "document", optional: !d.required,
      completion: { kind: "document_uploaded", documentType: d.documentType }, dueDate: rel(-7),
      blocks: [{ id: "b1", type: "documentChecklist", items: [{ documentType: d.documentType, required: d.required, wordLimit: d.wordLimit, writeWithUniplanr: true }] },
        ...(d.templateUrl ? [{ id: "b2", type: "linkList", links: [{ label: "Official template", url: d.templateUrl }] }] : [])] });
  }
  for (const e of req.essayPrompts) {
    add({ key: k(`essay.${e.id}`), title: `Essay: ${e.prompt.slice(0, 60)}`, stepType: "document", completion: { kind: "document_uploaded", documentType: "scholarship_essay" }, dueDate: rel(-7),
      blocks: [{ id: "b1", ...para(`Prompt: ${e.prompt}`, ...(e.wordLimit ? [`Limit: ${e.wordLimit} words`] : [])) },
        { id: "b2", type: "buttons", buttons: [{ label: "Write with Uniplanr", style: "primary", action: { kind: "write_document", documentType: "scholarship_essay" } }] }] });
  }
  if (req.references?.count) {
    add({ key: k("refs"), title: `Ask for ${req.references.count} recommendation letter(s)`, stepType: "document", completion: { kind: "manual" }, dueDate: rel(-21),
      blocks: [{ id: "b1", ...para(req.references.note ?? "Ask your referees early.") }] });
  }
  return out.map((t) => StepTemplateSchema.parse(t));
}
