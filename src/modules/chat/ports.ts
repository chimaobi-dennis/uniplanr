import type {
  Actor, BudgetCheck, DocumentContext, DocumentProject, DocumentTarget, EligibilityResult, Entitlements, Guide, KnowledgeSearchHit,
  MatchFilters, MatchResult, NotifyEvent, Page, PageRequest, ProfilePatch, ProgramEditionView, ProgramSearchFilters, ScholarshipMatchSummary,
  StudentProfile, Deadline,
} from "@/contracts";

/**
 * The slice of each neighbour module that chat calls. Declared here (structurally) so chat compiles and tests
 * against any implementation (fake or real) and is not broken by unrelated churn in another module's index.
 * Each is a strict subset of that module's public API.
 */
export interface AccountsPort {
  getProfile(actor: Actor): Promise<StudentProfile | null>;
  updateProfile(actor: Actor, patch: ProfilePatch): Promise<StudentProfile>;
}
export interface BillingPort {
  getEntitlements(userId: string): Promise<Entitlements>;
  checkBudget(userId: string, estimateMicroUsd: number): Promise<BudgetCheck>;
}
export interface CatalogPort {
  getEdition(id: string): Promise<ProgramEditionView | null>;
  searchEditions(filters: ProgramSearchFilters, page?: Partial<PageRequest>): Promise<Page<ProgramEditionView>>;
  buildPortalUrls(editionId: string): Promise<{ addToBasket: string; findOnPortal: string } | null>;
}
export interface MatchingPort {
  matchPrograms(profile: StudentProfile, filters?: Partial<MatchFilters>): Promise<MatchResult[]>;
  matchScholarships(profile: StudentProfile, entitlements: Entitlements, editionId?: string): Promise<ScholarshipMatchSummary>;
}
export interface GuidesPort {
  createGuide(profile: StudentProfile, editionIds: string[], opts?: { scholarshipEditionIds?: string[] }): Promise<Guide>;
  getGuide(actor: { userId: string | null; anonymousId: string | null }): Promise<Guide | null>;
  completeStep(guideId: string, stepId: string, answers?: Record<string, unknown>): Promise<Guide>;
  computeDeadlines(guideId: string): Promise<{ stepId: string; due: Deadline }[]>;
}
export interface KnowledgePort {
  searchKnowledge(query: string, opts?: { limit?: number; tags?: string[] }): Promise<KnowledgeSearchHit[]>;
}
export interface DocumentsPort {
  getStartInfo(userId: string, target: DocumentTarget, docType: string): Promise<{ aiPolicy: { level: string; note?: string; mustAcknowledge: boolean; aiBlocked: boolean }; existingProjectId: string | null }>;
  startDocument(userId: string, target: DocumentTarget, docType: string): Promise<DocumentProject>;
  buildContext(userId: string, projectId: string): Promise<DocumentContext>;
  interview(userId: string, projectId: string): Promise<{ questions: { id: string; text: string }[]; done: boolean }>;
  draft(userId: string, projectId: string): Promise<{ number: number; wordCount: number }>;
  revise(userId: string, projectId: string, instruction: string): Promise<{ number: number; wordCount: number }>;
  listProjects(userId: string): Promise<DocumentProject[]>;
}
export interface NotificationsPort { notify(event: NotifyEvent): Promise<unknown> }
export type { EligibilityResult };
