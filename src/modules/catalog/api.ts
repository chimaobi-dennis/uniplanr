import type {
  AdmissionPeriod, Page, PageRequest, Program, ProgramEdition, ProgramEditionView, ProgramSearchFilters, University,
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
  // ---- admin writes (ingestion publishes through these) ----
  upsertEdition(edition: ProgramEdition, actorId: string): Promise<ProgramEdition>;
  publishEdition(editionId: string, actorId: string): Promise<ProgramEdition>;
}
