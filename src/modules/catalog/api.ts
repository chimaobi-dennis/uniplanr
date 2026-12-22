import type {
  AdmissionPeriod, Page, Scholarship, ScholarshipEdition, ScholarshipProgramLink, PageRequest, Program, ProgramEdition, ProgramEditionView, ProgramSearchFilters, University,
} from "@/contracts";

export interface PortalUrls { addToBasket: string; findOnPortal: string; }
export type { CatalogAdminApi, EditionSubmission, PortalTemplates, CodeHistoryRow } from "./admin-api";

export interface EditionScholarship { scholarship: Scholarship; edition: ScholarshipEdition; link: ScholarshipProgramLink }

/** One country row (ISO 3166-1 alpha-2 code). The single source of truth for every country picker and for the study-destination pages. */
export interface CountryRecord { code: string; name: string; continent: string | null; timezone: string | null; phoneCode: string | null; isStudyDestination: boolean }

export interface CatalogApi {
  listUniversities(): Promise<University[]>;
  /** Every country, A to Z by name. */
  listCountries(): Promise<CountryRecord[]>;
  /** Only the countries Uniplanr supports as study destinations, A to Z by name. */
  listStudyDestinations(): Promise<CountryRecord[]>;
  /** All rounds of a programme incl. closed/archived/expected (previous/next round on programme pages). */
  listEditionsForProgram(programId: string): Promise<ProgramEdition[]>;
  /** Published scholarships linked to a programme edition. */
  listScholarshipsForEdition(editionId: string): Promise<EditionScholarship[]>;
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
  getScholarshipEdition(id: string): Promise<{ scholarship: Scholarship; edition: ScholarshipEdition } | null>;
  /** Scholarship schemes (display names, funders) for the editions above. */
  listScholarships(): Promise<Scholarship[]>;
  listScholarshipEditions(): Promise<ScholarshipEdition[]>;
  listScholarshipLinks(filter?: { programEditionId?: string; scholarshipEditionId?: string }): Promise<ScholarshipProgramLink[]>;
  // ---- admin writes (ingestion publishes through these) ----
  upsertEdition(edition: ProgramEdition, actorId: string): Promise<ProgramEdition>;
  publishEdition(editionId: string, actorId: string): Promise<ProgramEdition>;
  /** Archive an expired scholarship edition (called by the expiry job). */
  archiveScholarshipEdition(id: string): Promise<void>;
}

/** What `getCatalog()` returns: public reads plus the admin service. */
export type CatalogService = CatalogApi & import("./admin-api").CatalogAdminApi;
