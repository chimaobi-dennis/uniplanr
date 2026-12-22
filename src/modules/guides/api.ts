import type {
  Deadline, Guide, ResolveContext, Step, StepTemplate, StudentProfile, TemplateImpact, Track,
} from "@/contracts";
export interface GuidesApi {
  // ---- student side ----
  createGuide(profile: StudentProfile, editionIds: string[], opts?: { scholarshipEditionIds?: string[] }): Promise<Guide>;
  getGuide(actor: { userId: string | null; anonymousId: string | null }): Promise<Guide | null>;
  completeStep(guideId: string, stepId: string, answers?: Record<string, unknown>): Promise<Guide>;
  /** Re-resolve after a deadline/requirement/template change; never touches completed steps or answers. */
  replan(guideId: string, change: { kind: "edition" | "template" | "profile"; id: string }): Promise<Guide>;
  computeDeadlines(guideId: string): Promise<{ stepId: string; due: Deadline }[]>;
  // ---- template engine / admin ----
  listTracks(): Promise<Track[]>;
  listTemplates(filter?: { trackKey?: string; status?: StepTemplate["status"] }): Promise<StepTemplate[]>;
  resolveTemplates(context: ResolveContext): Promise<StepTemplate[]>;
  previewTrack(trackKey: string, context: ResolveContext): Promise<Step[]>;
  saveDraft(template: StepTemplate, actorId: string): Promise<StepTemplate>;
  impact(templateId: string): Promise<TemplateImpact>;
  publishVersion(templateId: string, opts: { addToExistingPlans: boolean }, actorId: string): Promise<StepTemplate>;
}
