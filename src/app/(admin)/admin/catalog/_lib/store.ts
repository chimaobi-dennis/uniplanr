import type {
  AdmissionPeriod, KnowledgeEntry, Program, ProgramEdition, Scholarship, ScholarshipEdition, ScholarshipProgramLink, University,
} from "@/contracts";
import { fixtureAdmissionPeriods, fixtureEditions, fixturePrograms, fixtureUniversities } from "@/modules/catalog";

export interface Submission { editionId: string; submittedBy: string; submittedAt: string; note?: string }
export interface PortalTemplates { addToBasket: string; search: string; listingCrawl: string; version: number }
export interface UniFile { id: string; universityId: string; name: string; kind: "logo" | "cover" | "document"; url: string }
export interface DocumentTypeRow { key: string; label: string; wordLimit?: number; pageLimit?: number; aiAssistance: "allowed" | "forbidden" | "unspecified"; template?: string }
export interface BlogPost { id: string; slug: string; title: string; body: string; category: string; status: "draft" | "scheduled" | "published"; publishAt?: string; imageUrl?: string; checks: string[] }

/** Admin-side catalogue repository. In-memory today; WS-A's tables replace it behind this interface (see status Asks). */
export interface CatalogAdminStore {
  universities: Map<string, University>;
  programs: Map<string, Program>;
  editions: Map<string, ProgramEdition>;
  codeHistory: { programId: string; code: string; editionId?: string }[];
  submissions: Map<string, Submission>;
  periods: Map<string, AdmissionPeriod>;
  portalTemplates: PortalTemplates;
  files: UniFile[];
  scholarships: Map<string, Scholarship>;
  scholarshipEditions: Map<string, ScholarshipEdition>;
  scholarshipLinks: ScholarshipProgramLink[];
  knowledgeIds: Set<string>;
  knowledgeVersions: Map<string, KnowledgeEntry[]>;
  documentTypes: Map<string, DocumentTypeRow>;
  writingTemplates: Map<string, { key: string; title: string; body: string; documentType: string }>;
  posts: Map<string, BlogPost>;
  nextId(prefix: string): string;
}

export function createStore(): CatalogAdminStore {
  let n = 0;
  const store: CatalogAdminStore = {
    universities: new Map(fixtureUniversities.map((u) => [u.id, structuredClone(u)])),
    programs: new Map(fixturePrograms.map((p) => [p.id, structuredClone(p)])),
    editions: new Map(fixtureEditions.map((e) => [e.id, structuredClone(e)])),
    codeHistory: fixtureEditions.map((e) => ({ programId: e.programId, code: e.programCode, editionId: e.id })),
    submissions: new Map(),
    periods: new Map(fixtureAdmissionPeriods.map((p) => [p.id, structuredClone(p)])),
    portalTemplates: {
      addToBasket: "https://www.universityadmissions.se/intl/addtobasket?period={periodCode}&id={programCode}",
      search: "https://www.universityadmissions.se/intl/search?freeText={programCode}&period={periodId}&sortBy=relevance",
      listingCrawl: "https://www.universityadmissions.se/intl/search?period={periodId}&sortBy=nameAsc&programmes=true&advancedLevel=true&searchableOnly=true&languageOfInstruction=en",
      version: 1,
    },
    files: [],
    scholarships: new Map(),
    scholarshipEditions: new Map(),
    scholarshipLinks: [],
    knowledgeIds: new Set(),
    knowledgeVersions: new Map(),
    documentTypes: new Map([
      ["sop", { key: "sop", label: "Statement of purpose", wordLimit: 600, aiAssistance: "allowed" as const }],
      ["cv", { key: "cv", label: "CV", pageLimit: 2, aiAssistance: "allowed" as const }],
    ]),
    writingTemplates: new Map(),
    posts: new Map(),
    nextId: (prefix) => `${prefix}_${++n}_${Date.now().toString(36)}`,
  };
  return store;
}

const g = globalThis as unknown as { __j2Store?: CatalogAdminStore };
export function getStore(): CatalogAdminStore {
  return (g.__j2Store ??= createStore());
}
export function resetStore(): CatalogAdminStore {
  return (g.__j2Store = createStore());
}
