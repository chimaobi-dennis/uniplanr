/**
 * Ports: everything WS-M needs from other modules, expressed as narrow interfaces.
 * `real.ts` adapts the neighbours' public `index.ts` to these; tests and the fake use in-memory implementations.
 * This keeps the module independent of neighbours that have not merged yet.
 */
import type {
  DocumentTarget, Entitlements, DocumentSlotResult, BudgetCheck, KnowledgeSearchHit, ProfilePatch, ProgramEditionView,
  Scholarship, ScholarshipEdition, StudentProfile, TaskKey, AiCallContext, PlanKey,
} from "@/contracts";
import type { DocumentsRepo } from "./repo";

export interface CatalogPort {
  getEdition(id: string): Promise<ProgramEditionView | null>;
  /** Used to detect other universities/programmes named in a draft (cross-programme contamination). */
  listKnownNames(): Promise<{ universities: string[]; programmes: string[] }>;
}
export interface ScholarshipView {
  scholarship: Scholarship;
  edition: ScholarshipEdition;
  /** Funder values/mission text, verbatim from the record. TODO(contracts): not yet in ScholarshipSchema. */
  funderMission?: string;
  /** The programme edition the student is applying to with this scholarship. */
  appliedProgramEditionId?: string;
}
export interface ScholarshipPort { getScholarshipEdition(id: string, userId: string): Promise<ScholarshipView | null> }
export interface ProfilePort {
  getProfile(userId: string): Promise<StudentProfile | null>;
  updateProfile(userId: string, patch: ProfilePatch): Promise<unknown>;
}
export interface MatchingPort { fitReasons(userId: string, programEditionId: string): Promise<string[]> }
export interface KnowledgePort { search(query: string, limit: number): Promise<KnowledgeSearchHit[]> }
export interface BillingPort {
  getEntitlements(userId: string): Promise<Entitlements>;
  consumeDocumentSlot(input: { userId: string; target: DocumentTarget; docType: string }): Promise<DocumentSlotResult>;
  checkBudget(userId: string, estimateMicroUsd: number): Promise<BudgetCheck>;
}
export interface AiPort {
  run<T = unknown>(task: TaskKey, input: unknown, ctx: AiCallContext): Promise<{ output: T }>;
}
export interface GuidesPort {
  /** Marks the plan step for this document ready (export) or uploaded. Optional until WS-F ships it. */
  markDocumentReady?(userId: string, target: DocumentTarget, docType: string): Promise<void>;
}
export interface AdvisorPort { isAssigned(studentId: string, advisorId: string): Promise<boolean> }
export interface AuditPort { record(e: { actor: string; action: string; target: string; reason?: string; at: string }): Promise<void> }

export interface ObjectStorage {
  /** Bytes are encrypted at rest by the adapter (envelope encryption, WS-L crypto) before storing. */
  put(key: string, bytes: Uint8Array, mime: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
  signedDownloadUrl(key: string, opts: { ttlSeconds: number; filename: string }): Promise<string>;
  /**
   * Direct-to-storage upload for files too large for a request body. The URL must accept one browser `PUT` of the raw bytes with a
   * `Content-Type` header, and must not allow the object to be replaced once it exists (it is scanned after the first upload).
   */
  signedUploadUrl(key: string, opts: { ttlSeconds: number; mime: string; maxBytes: number }): Promise<string>;
  /** True only when `signedUploadUrl` returns a URL a browser can really upload to. Absent or false: direct uploads are refused. */
  readonly supportsDirectUpload?: boolean;
  /** Stored size in bytes without downloading the object, or null when unknown. Lets an oversized upload be dropped unread. */
  sizeOf?(key: string): Promise<number | null>;
}
export interface VirusScanner { scan(bytes: Uint8Array): Promise<"clean" | "infected"> }

export interface DocumentsDeps {
  repo: DocumentsRepo;
  catalog: CatalogPort;
  scholarships: ScholarshipPort;
  profiles: ProfilePort;
  matching: MatchingPort;
  knowledge: KnowledgePort;
  billing: BillingPort;
  ai: AiPort;
  storage: ObjectStorage;
  scanner: VirusScanner;
  advisors: AdvisorPort;
  guides?: GuidesPort;
  audit?: AuditPort;
  now?: () => string;
  newId?: (prefix: string) => string;
  /** Plan key for AI call context; defaults to the entitlement's plan. */
  planOf?: (e: Entitlements) => PlanKey;
  config?: { maxUploadBytes?: number; maxInlineUploadBytes?: number; retentionDays?: number; signedUrlTtlSeconds?: number };
}
