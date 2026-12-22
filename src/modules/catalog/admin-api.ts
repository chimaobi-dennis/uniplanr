import type {
  AdmissionPeriod, Program, ProgramEdition, ProgramEditionView, Scholarship, ScholarshipEdition, ScholarshipProgramLink, University,
} from "@/contracts";
import type { CountryRecord } from "./api";

export interface EditionSubmission { submittedBy?: string; submittedAt?: string; reviewedBy?: string; reviewedAt?: string; reviewNote?: string }
export interface PortalTemplates { addToBasket: string; search: string; listingCrawl: string; version: number }
export interface CodeHistoryRow { programId: string; code: string; editionId?: string; admissionPeriodId?: string }

/**
 * Admin-side catalogue service (WS-J2 screens). Rules about WHO may do what live in the admin screens (`can()`, maker-checker);
 * this layer stores, never publishes by itself except through `publishEdition`/`publishScholarshipEdition`, and never deletes.
 * Writes return the stored value. Every method takes the acting user id for audit columns.
 */
export interface CatalogAdminApi {
  /** Every university, including inactive ones (public `listUniversities` returns active only). */
  listAllUniversities(): Promise<University[]>;
  saveUniversity(u: University, actorId: string): Promise<University>;
  /** Adds or updates a country (code is the key). Never deletes: a country can only stop being a study destination. */
  saveCountry(c: CountryRecord, actorId: string): Promise<CountryRecord>;
  /** Moves programmes and scholarships to `keepId`; the dropped university is deactivated, never deleted. */
  mergeUniversities(keepId: string, dropId: string, actorId: string): Promise<{ moved: number }>;
  listPrograms(): Promise<Program[]>;
  saveProgram(p: Program, actorId: string): Promise<Program>;
  /** Moves editions and code history to `keepId`, marks the dropped programme as merged (its slug keeps resolving). */
  mergePrograms(keepId: string, dropId: string, actorId: string): Promise<{ editionsMoved: number; redirectSlug: string }>;
  /** Every edition whatever its review status (public reads only show published). */
  listAllEditions(): Promise<ProgramEditionView[]>;
  getEditionAdmin(id: string): Promise<{ view: ProgramEditionView; submission: EditionSubmission } | null>;
  /** Creates or updates a DRAFT/IN_REVIEW edition; refuses to modify a published one. `submit` moves it to in_review and records the submitter. */
  saveEditionDraft(edition: ProgramEdition, actorId: string, opts?: { submit?: boolean }): Promise<ProgramEdition>;
  /** Inserts several drafts (roll-forward clones, import). Existing published editions are never overwritten. */
  saveEditionDrafts(editions: ProgramEdition[], actorId: string): Promise<number>;
  sendBackEdition(id: string, actorId: string, note?: string): Promise<ProgramEdition>;
  setEditionStatus(id: string, status: ProgramEdition["status"], actorId: string): Promise<ProgramEdition>;
  listCodeHistory(programId: string): Promise<CodeHistoryRow[]>;
  saveAdmissionPeriod(p: AdmissionPeriod, actorId: string): Promise<AdmissionPeriod>;
  getPortalTemplates(): Promise<PortalTemplates>;
  savePortalTemplates(t: Omit<PortalTemplates, "version">, actorId: string): Promise<PortalTemplates>;
  /** SI list publish/removal flips this flag on already-published editions (it is not a content change). */
  setSiEligible(editionIds: string[], eligible: boolean): Promise<number>;
  setLinkHealth(editionId: string, health: "ok" | "broken" | "unchecked"): Promise<void>;
  // scholarships
  listAllScholarships(): Promise<{ scholarship: Scholarship; editions: ScholarshipEdition[] }[]>;
  getScholarshipEditionAdmin(id: string): Promise<{ scholarship: Scholarship; edition: ScholarshipEdition } | null>;
  saveScholarship(sc: Scholarship, ed: ScholarshipEdition, actorId: string): Promise<ScholarshipEdition>;
  publishScholarshipEdition(id: string, actorId: string): Promise<ScholarshipEdition>;
  addScholarshipLinks(links: ScholarshipProgramLink[], actorId: string): Promise<number>;
  listLinks(scholarshipEditionId: string): Promise<ScholarshipProgramLink[]>;
}
