import type {
  AdmissionPeriod, Page, ScholarshipEdition, ScholarshipProgramLink, PageRequest, Program, ProgramEdition, ProgramEditionView, ProgramSearchFilters, University,
} from "@/contracts";

export interface PortalUrls { addToBasket: string; findOnPortal: string; }

export interface CatalogApi {
  // ---- read API (public pages, chat, matching) ----
  getUniversity(id: string): Promise<University | null>;
  getProgramBySlug(slug: string): Promise<Program | null>;
  getEdition(id: string): Promise<ProgramEditionView | null>;
  /** Resolves current edition by programme slug, or an old code via code history. */
  resolveEdition(slugOrCode: string): Promise<ProgramEditionView | null>;
  searchEditions(filters: ProgramSearchFilters, page?: Partial<PageRequest>): Promise<Page<ProgramEditionView>>;
  listAdmissionPeriods(): Promise<AdmissionPeriod[]>;
  /** URLs are generated from templates + edition.portal, never typed. */
  buildPortalUrls(editionId: string): Promise<PortalUrls | null>;
  /** Published scholarship editions and their programme links (consumed by matching). */
  listScholarshipEditions(): Promise<ScholarshipEdition[]>;
  listScholarshipLinks(filter?: { programEditionId?: string; scholarshipEditionId?: string }): Promise<ScholarshipProgramLink[]>;
  // ---- admin writes (ingestion publishes through these) ----
  upsertEdition(edition: ProgramEdition, actorId: string): Promise<ProgramEdition>;
  publishEdition(editionId: string, actorId: string): Promise<ProgramEdition>;
}
