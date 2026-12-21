import type { CatalogApi } from "./api";
import { fixtureAdmissionPeriods, fixtureEditions, fixturePrograms, fixtureUniversities } from "./fixtures";
import type { ProgramEdition, ProgramEditionView } from "@/contracts";

export function createCatalogFake(seed: ProgramEdition[] = fixtureEditions): CatalogApi {
  const editions = new Map(seed.map((e) => [e.id, e]));
  const view = (e: ProgramEdition): ProgramEditionView | null => {
    const program = fixturePrograms.find((p) => p.id === e.programId);
    const university = fixtureUniversities.find((u) => u.id === program?.universityId);
    return program && university ? { edition: e, program, university } : null;
  };
  return {
    async getUniversity(id) { return fixtureUniversities.find((u) => u.id === id) ?? null; },
    async getProgramBySlug(slug) { return fixturePrograms.find((p) => p.slug === slug) ?? null; },
    async getEdition(id) { const e = editions.get(id); return e ? view(e) : null; },
    async resolveEdition(key) {
      const p = fixturePrograms.find((x) => x.slug === key);
      const e = [...editions.values()].find((x) => x.programCode === key || (p && x.programId === p.id));
      return e ? view(e) : null;
    },
    async searchEditions(filters) {
      const items = [...editions.values()].filter((e) => e.reviewStatus === "published").map(view).filter((v): v is ProgramEditionView => !!v)
        .filter((v) => !filters.text || v.program.name.toLowerCase().includes(filters.text.toLowerCase()))
        .filter((v) => !filters.fields || filters.fields.includes(v.program.field))
        .filter((v) => !filters.universityIds || filters.universityIds.includes(v.university.id))
        .filter((v) => !filters.status || filters.status.includes(v.edition.status));
      return { items, nextCursor: null };
    },
    async listUniversities() { return fixtureUniversities; },
    async listEditionsForProgram(programId) { return [...editions.values()].filter((e) => e.programId === programId); },
    async listScholarshipsForEdition() { return []; },
    async getScholarshipEdition() { return null; },
    async listScholarships() { return []; },
    async listScholarshipEditions() { return []; },
    async listScholarshipLinks() { return []; },
    async listAdmissionPeriods() { return fixtureAdmissionPeriods; },
    async buildPortalUrls(id) {
      const e = editions.get(id);
      if (!e) return null;
      const base = "https://www.universityadmissions.se/intl";
      return {
        addToBasket: `${base}/addtobasket?period=${e.portal.periodCode}&id=${e.portal.programCode}`,
        findOnPortal: `${base}/search?freeText=${e.portal.programCode}&period=${e.portal.periodId}&sortBy=relevance`,
      };
    },
    async upsertEdition(e) { editions.set(e.id, e); return e; },
    async publishEdition(id) {
      const e = editions.get(id);
      if (!e) throw new Error("edition not found");
      const p = { ...e, reviewStatus: "published" as const };
      editions.set(id, p);
      return p;
    },
  };
}
