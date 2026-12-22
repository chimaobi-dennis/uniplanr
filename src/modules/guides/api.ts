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
  /** Decision step (LEGACY_PARITY S1): record admitted/rejected per programme, accept exactly one offer (unlocks Visa and Pre-arrival for that edition). */
  recordOutcome(guideId: string, programEditionId: string, outcome: "admitted" | "rejected"): Promise<Guide>;
  acceptOffer(guideId: string, programEditionId: string): Promise<Guide>;
  /** Portal-basket ranking and selection (locked after the round deadline; limited by the portal programme limit). */
  setRanking(guideId: string, orderedProgramEditionIds: string[]): Promise<Guide>;
  addProgramme(guideId: string, programEditionId: string): Promise<Guide>;
  /** Documents calls this when a required document is exported/uploaded; completes the matching open document steps. Returns the step ids completed. */
  markDocumentReady(userId: string, target: { type: "program_edition" | "scholarship_edition"; id: string }, docType: string): Promise<{ completedStepIds: string[] }>;
  computeDeadlines(guideId: string): Promise<{ stepId: string; due: Deadline }[]>;
  // ---- template engine / admin ----
  listTracks(): Promise<Track[]>;
  /** Create or update a track (unique by key). New tracks are saved as draft; an existing track keeps its status. */
  saveTrack(track: Track, actorId: string): Promise<Track>;
  listTemplates(filter?: { trackKey?: string; status?: StepTemplate["status"] }): Promise<StepTemplate[]>;
  resolveTemplates(context: ResolveContext): Promise<StepTemplate[]>;
  previewTrack(trackKey: string, context: ResolveContext): Promise<Step[]>;
  saveDraft(template: StepTemplate, actorId: string): Promise<StepTemplate>;
  impact(templateId: string): Promise<TemplateImpact>;
  publishVersion(templateId: string, opts: { addToExistingPlans: boolean }, actorId: string): Promise<StepTemplate>;
}
