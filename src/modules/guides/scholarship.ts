import type { Deadline, StepTemplateInput } from "./types";
import { StepTemplateSchema, type StepTemplate } from "./types";

// TODO(contracts): mirrors ADMIN_PLAN §2.3b ScholarshipRequirements; WS-0/WS-D own the final shape.
export interface ScholarshipRequirements {
  scholarshipId: string;
  name: string;
  applicationMode: "separate_application" | "automatic_with_admission" | "nomination_by_university" | "unknown";
  applyUrl?: string;
  sourceUrl?: string;
  documents: { id: string; documentTypeId: string; label?: string; required: boolean; templateUrl?: string; wordLimit?: number }[];
  essayPrompts: { id: string; prompt: string; wordLimit?: number }[];
  references?: { count: number; note?: string };
  deadline?: Deadline;
  /** true when the scholarship can only be applied for after admission */
  afterAdmission?: boolean;
}

/**
 * Generates the scholarship sub-plan as step templates from the typed record.
 * Wording is neutral; any text a student reads that is not from the record is
 * defined in content/step-templates (data), not here.
 */
export function scholarshipSubplan(req: ScholarshipRequirements, opts: { id?: string } = {}): StepTemplate[] {
  const k = (s: string) => `sch.${req.scholarshipId}.${s}`;
  const base = { scope: { kind: "scholarship" as const, scholarshipId: req.scholarshipId }, trackKey: "scholarships", repeat: "per_scholarship" as const, status: "published" as const, version: 1 };
  const due: StepTemplateInput["dueDate"] = req.deadline
    ? { kind: "fixed", at: req.deadline.at, timeZone: req.deadline.timeZone }
    : { kind: "none" };
  const sources = req.sourceUrl ? [{ url: req.sourceUrl }] : [];
  const out: StepTemplateInput[] = [];
  let order = 0;
  const add = (t: Omit<StepTemplateInput, "id" | "scope" | "trackKey" | "status" | "version" | "order">) =>
    out.push({ ...base, id: `${opts.id ?? "gen"}:${t.key}`, order: order++, sources, ...t } as StepTemplateInput);

  if (req.afterAdmission || req.applicationMode === "nomination_by_university") {
    add({ key: k("check-admission"), title: `Check your admission status for ${req.name}`, blocks: [
      { id: "b1", type: "alert", tone: "info", body: "This scholarship depends on your admission result. Confirm it before you start." },
    ], completion: "manual" });
  }
  const dep = out.length ? [out[0].key] : [];
  if (req.applicationMode === "automatic_with_admission") {
    add({ key: k("info"), title: `${req.name}: considered with your programme application`, blocks: [
      { id: "b1", type: "richText", markdown: "You do not apply separately; check the official page for conditions." },
      ...(req.sourceUrl ? [{ id: "b2", type: "linkList" as const, links: [{ label: "Official page", url: req.sourceUrl }] }] : []),
    ], completion: "link_confirmed" });
    return out.map((t) => StepTemplateSchema.parse(t));
  }
  add({ key: k("apply"), title: `Apply for ${req.name}`, stepType: "form", dueDate: due, dependsOn: dep, completion: "manual", blocks: [
    ...(req.applyUrl ? [{ id: "b1", type: "buttons" as const, items: [{ label: "Open the official application", style: "primary" as const, action: { kind: "open_url" as const, url: req.applyUrl } }] }] : [{ id: "b1", type: "alert" as const, tone: "warning" as const, body: "Apply link not verified yet; check the funder's official page." }]),
  ], unverified: !req.applyUrl });
  const applyKey = k("apply");
  for (const d of req.documents) {
    add({ key: k(`doc.${d.id}`), title: `${d.label ?? d.documentTypeId} for ${req.name}`, stepType: "document", optional: !d.required, completion: "document_ready",
      dueDate: req.deadline ? { kind: "relative_to_deadline", deadline: "scholarshipDeadline", offsetDays: -7 } : { kind: "none" },
      blocks: [{ id: "b1", type: "documentChecklist", items: [{ documentTypeId: d.documentTypeId, label: d.label, required: d.required, writeWithUniplanr: true, note: d.wordLimit ? `Limit: ${d.wordLimit} words` : undefined }] },
        ...(d.templateUrl ? [{ id: "b2", type: "linkList" as const, links: [{ label: "Official template", url: d.templateUrl }] }] : [])] });
  }
  for (const e of req.essayPrompts) {
    add({ key: k(`essay.${e.id}`), title: `Essay: ${e.prompt.slice(0, 60)}`, stepType: "document", completion: "document_ready",
      dueDate: req.deadline ? { kind: "relative_to_deadline", deadline: "scholarshipDeadline", offsetDays: -7 } : { kind: "none" },
      blocks: [{ id: "b1", type: "richText", markdown: `Prompt: ${e.prompt}${e.wordLimit ? `\n\nLimit: ${e.wordLimit} words` : ""}` },
        { id: "b2", type: "buttons", items: [{ label: "Write with Uniplanr", style: "primary", action: { kind: "write_document", documentTypeId: "scholarship_essay" } }] }] });
  }
  if (req.references?.count) {
    add({ key: k("refs"), title: `Ask for ${req.references.count} recommendation letter(s)`, stepType: "document", completion: "manual",
      dueDate: req.deadline ? { kind: "relative_to_deadline", deadline: "scholarshipDeadline", offsetDays: -21 } : { kind: "none" },
      blocks: [{ id: "b1", type: "richText", markdown: req.references.note ?? "Ask your referees early." }] });
  }
  void applyKey;
  return out.map((t) => StepTemplateSchema.parse(t));
}
