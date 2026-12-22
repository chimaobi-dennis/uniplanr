import { AppError, type AdmissionPeriod, type Program, type ProgramEdition, type ProgramEditionView, type Scholarship, type ScholarshipEdition, type ScholarshipProgramLink, type University } from "@/contracts";
import type { CatalogAdminApi, CodeHistoryRow, EditionSubmission, PortalTemplates } from "./admin-api";
import type { CatalogService, CountryRecord } from "./api";
import { fixtureAdmissionPeriods, fixtureEditions, fixturePrograms, fixtureUniversities } from "./fixtures";
import { DEFAULT_TEMPLATES, matchesFilters, paginate, portalUrls, sortViews } from "./shared";
import type { CatalogEvents } from "./events";
import { globalSingleton } from "./state";

export interface MemoryState {
  countries: Map<string, CountryRecord>;
  universities: Map<string, University>;
  programs: Map<string, Program>;
  editions: Map<string, ProgramEdition>;
  codeHistory: CodeHistoryRow[];
  submissions: Map<string, EditionSubmission>;
  periods: Map<string, AdmissionPeriod>;
  templates: PortalTemplates;
  scholarships: Map<string, Scholarship>;
  scholarshipEditions: Map<string, ScholarshipEdition>;
  links: ScholarshipProgramLink[];
  /** slug of a merged-away programme -> id of the programme that kept its editions */
  redirects: Map<string, string>;
}

export function seedState(seed: { editions?: ProgramEdition[] } = {}): MemoryState {
  const editions = seed.editions ?? fixtureEditions;
  const country = (code: string, name: string, isStudyDestination: boolean): [string, CountryRecord] => [code, { code, name, continent: "Europe", timezone: null, phoneCode: null, isStudyDestination }];
  return {
    countries: new Map([country("SE", "Sweden", true), country("DE", "Germany", false), country("NO", "Norway", false)]),
    universities: new Map(fixtureUniversities.map((u) => [u.id, structuredClone(u)])),
    programs: new Map(fixturePrograms.map((p) => [p.id, structuredClone(p)])),
    editions: new Map(editions.map((e) => [e.id, structuredClone(e)])),
    codeHistory: editions.map((e) => ({ programId: e.programId, code: e.programCode, editionId: e.id, admissionPeriodId: e.admissionPeriodId })),
    submissions: new Map(),
    periods: new Map(fixtureAdmissionPeriods.map((p) => [p.id, structuredClone(p)])),
    templates: { ...DEFAULT_TEMPLATES },
    scholarships: new Map(),
    scholarshipEditions: new Map(),
    links: [],
    redirects: new Map(),
  };
}

const SHARED_KEY = "catalog.memory";
/** The process-wide in-memory state used by `getCatalog()` in fake mode (and as the fallback when no database is configured). */
export const sharedMemoryState = (): MemoryState => globalSingleton(SHARED_KEY, () => seedState());

export function createCatalogMemory(opts: { state?: MemoryState; events?: CatalogEvents; now?: () => Date } = {}): CatalogService {
  const s = opts.state ?? seedState();
  const now = () => (opts.now?.() ?? new Date()).toISOString();
  const events = () => opts.events;
  const view = (e: ProgramEdition): ProgramEditionView | null => {
    const program = s.programs.get(e.programId);
    const university = program && s.universities.get(program.universityId);
    return program && university ? { edition: e, program, university } : null;
  };
  const views = (onlyPublished: boolean) => [...s.editions.values()].filter((e) => !onlyPublished || e.reviewStatus === "published").map(view).filter((v): v is ProgramEditionView => !!v);
  const must = <T,>(v: T | undefined | null, what: string): T => { if (v == null) throw new AppError("not_found", `${what} not found`); return v; };
  const publishedScholarshipEditions = () => [...s.scholarshipEditions.values()].filter((e) => e.reviewStatus === "published");
  const clone = <T,>(v: T): T => structuredClone(v);

  const admin: CatalogAdminApi = {
    async saveUniversity(u) {
      const dup = u.universityCode && [...s.universities.values()].find((x) => x.id !== u.id && x.universityCode === u.universityCode);
      if (dup) throw new AppError("conflict", `University code ${u.universityCode} is already used by ${dup.name}`);
      s.universities.set(u.id, clone(u));
      return u;
    },
    async listAllUniversities() { return [...s.universities.values()].map(clone); },
    async saveCountry(c) { s.countries.set(c.code, clone(c)); return clone(c); },
    async mergeUniversities(keepId, dropId) {
      if (keepId === dropId || !s.universities.has(keepId) || !s.universities.has(dropId)) throw new AppError("not_found", "Universities not found");
      let moved = 0;
      for (const p of s.programs.values()) if (p.universityId === dropId) { p.universityId = keepId; moved++; }
      const dropped = s.universities.get(dropId);
      if (dropped) s.universities.set(dropId, { ...dropped, status: "inactive" });
      return { moved };
    },
    async listPrograms() { return [...s.programs.values()].map(clone); },
    async saveProgram(p) {
      if (!s.universities.has(p.universityId)) throw new AppError("validation_failed", "Unknown university");
      const clash = [...s.programs.values()].find((x) => x.slug === p.slug && x.id !== p.id);
      if (clash) throw new AppError("conflict", `Slug ${p.slug} is already used`);
      s.programs.set(p.id, clone(p));
      return p;
    },
    async mergePrograms(keepId, dropId) {
      const keep = s.programs.get(keepId), drop = s.programs.get(dropId);
      if (!keep || !drop || keepId === dropId) throw new AppError("not_found", "Programmes not found");
      let editionsMoved = 0;
      for (const e of s.editions.values()) if (e.programId === dropId) { e.programId = keepId; editionsMoved++; }
      for (const h of s.codeHistory) if (h.programId === dropId) h.programId = keepId;
      s.programs.delete(dropId);
      s.redirects.set(drop.slug, keepId);
      return { editionsMoved, redirectSlug: drop.slug };
    },
    async listAllEditions() { return views(false).map(clone); },
    async getEditionAdmin(id) {
      const e = s.editions.get(id);
      const v = e && view(e);
      return v ? { view: clone(v), submission: { ...(s.submissions.get(id) ?? {}) } } : null;
    },
    async saveEditionDraft(e, actorId, o = {}) {
      const prev = s.editions.get(e.id);
      if (prev?.reviewStatus === "published") throw new AppError("conflict", "Published editions are edited through a new draft (reopen it first).");
      const dupe = [...s.editions.values()].find((x) => x.id !== e.id && x.programId === e.programId && x.academicYear === e.academicYear && x.intakeTerm === e.intakeTerm);
      if (dupe) throw new AppError("conflict", "This programme already has an edition for that year and intake");
      const next: ProgramEdition = { ...clone(e), reviewStatus: o.submit ? "in_review" : "draft" };
      if (!prev || prev.programCode !== e.programCode) s.codeHistory.push({ programId: e.programId, code: e.programCode, editionId: e.id, admissionPeriodId: e.admissionPeriodId });
      s.editions.set(e.id, next);
      if (o.submit) s.submissions.set(e.id, { submittedBy: actorId, submittedAt: now() });
      return next;
    },
    async saveEditionDrafts(editions) {
      let n = 0;
      for (const e of editions) {
        const prev = s.editions.get(e.id);
        if (prev?.reviewStatus === "published") continue;
        s.editions.set(e.id, { ...clone(e), reviewStatus: "draft" });
        if (!prev) s.codeHistory.push({ programId: e.programId, code: e.programCode, editionId: e.id, admissionPeriodId: e.admissionPeriodId });
        n++;
      }
      return n;
    },
    async sendBackEdition(id, _actor, note) {
      const e = must(s.editions.get(id), "Edition");
      const d: ProgramEdition = { ...e, reviewStatus: "draft" };
      s.editions.set(id, d);
      const sub = s.submissions.get(id);
      if (sub) s.submissions.set(id, { ...sub, reviewNote: note });
      return d;
    },
    async setEditionStatus(id, status) {
      const e = must(s.editions.get(id), "Edition");
      const n = { ...e, status };
      s.editions.set(id, n);
      return n;
    },
    async listCodeHistory(programId) { return s.codeHistory.filter((h) => h.programId === programId).map(clone); },
    async saveAdmissionPeriod(p) {
      const dup = [...s.periods.values()].find((x) => x.id !== p.id && x.portalPeriodCode === p.portalPeriodCode);
      if (dup) throw new AppError("conflict", `Period code ${p.portalPeriodCode} is already used`);
      s.periods.set(p.id, clone(p));
      return p;
    },
    async getPortalTemplates() { return { ...s.templates }; },
    async savePortalTemplates(t) { s.templates = { ...t, version: s.templates.version + 1 }; return { ...s.templates }; },
    async setSiEligible(ids, eligible) {
      let n = 0;
      for (const id of ids) { const e = s.editions.get(id); if (e) { s.editions.set(id, { ...e, siEligible: eligible }); n++; } }
      return n;
    },
    async setLinkHealth(editionId, health) {
      const e = must(s.editions.get(editionId), "Edition");
      s.editions.set(editionId, { ...e, portal: { ...e.portal, linkHealth: health, linkCheckedAt: now() } });
    },
    async listAllScholarships() {
      return [...s.scholarships.values()].map((scholarship) => ({ scholarship: clone(scholarship), editions: [...s.scholarshipEditions.values()].filter((e) => e.scholarshipId === scholarship.id).map(clone) }));
    },
    async getScholarshipEditionAdmin(id) {
      const edition = s.scholarshipEditions.get(id);
      const scholarship = edition && s.scholarships.get(edition.scholarshipId);
      return edition && scholarship ? { scholarship: clone(scholarship), edition: clone(edition) } : null;
    },
    async saveScholarship(sc, ed) {
      const prev = s.scholarshipEditions.get(ed.id);
      if (prev?.reviewStatus === "published") throw new AppError("conflict", "Published scholarship editions are changed through a new draft.");
      s.scholarships.set(sc.id, clone(sc));
      const next: ScholarshipEdition = { ...clone(ed), reviewStatus: "draft" };
      s.scholarshipEditions.set(ed.id, next);
      return next;
    },
    async publishScholarshipEdition(id) {
      const e = must(s.scholarshipEditions.get(id), "Scholarship edition");
      const p: ScholarshipEdition = { ...e, reviewStatus: "published", lastVerified: now() };
      s.scholarshipEditions.set(id, p);
      return p;
    },
    async addScholarshipLinks(links) {
      let added = 0;
      for (const l of links) {
        if (!l.source?.url) throw new AppError("validation_failed", "Every programme link needs a source");
        if (!s.links.some((x) => x.scholarshipEditionId === l.scholarshipEditionId && x.programEditionId === l.programEditionId)) { s.links.push(clone(l)); added++; }
      }
      return added;
    },
    async listLinks(id) { return s.links.filter((l) => l.scholarshipEditionId === id).map(clone); },
  };

  return {
    ...admin,
    async getUniversity(id) { return s.universities.get(id) ?? null; },
    async getProgramBySlug(slug) { const id = s.redirects.get(slug); return [...s.programs.values()].find((p) => (id ? p.id === id : p.slug === slug)) ?? null; },
    async getEdition(id) { const e = s.editions.get(id); return e && e.reviewStatus === "published" ? view(e) : null; },
    async resolveEdition(key) {
      const p = [...s.programs.values()].find((x) => x.slug === key);
      const pub = [...s.editions.values()].filter((e) => e.reviewStatus === "published");
      const byProgram = p ? pub.filter((e) => e.programId === p.id).sort((a, b) => b.academicYear - a.academicYear)[0] : undefined;
      const byCode = pub.find((e) => e.programCode === key) ?? (() => {
        const h = s.codeHistory.find((x) => x.code === key);
        return h ? pub.filter((e) => e.programId === h.programId).sort((a, b) => b.academicYear - a.academicYear)[0] : undefined;
      })();
      const e = byProgram ?? byCode;
      return e ? view(e) : null;
    },
    async searchEditions(filters, page) {
      const items = views(true).filter((v) => matchesFilters(v, filters)).sort(sortViews);
      return { ...paginate(items, page), total: items.length };
    },
    async listCountries() { return [...s.countries.values()].map(clone).sort((a, b) => a.name.localeCompare(b.name)); },
    async listStudyDestinations() { return [...s.countries.values()].filter((c) => c.isStudyDestination).map(clone).sort((a, b) => a.name.localeCompare(b.name)); },
    async listUniversities() { return [...s.universities.values()].filter((u) => u.status === "active"); },
    async listEditionsForProgram(programId) { return [...s.editions.values()].filter((e) => e.programId === programId && e.reviewStatus === "published"); },
    async listScholarshipsForEdition(editionId) {
      return s.links.filter((l) => l.programEditionId === editionId).flatMap((link) => {
        const edition = s.scholarshipEditions.get(link.scholarshipEditionId);
        const scholarship = edition && s.scholarships.get(edition.scholarshipId);
        return edition && scholarship && edition.reviewStatus === "published" ? [{ scholarship, edition, link }] : [];
      });
    },
    async getScholarshipEdition(id) {
      const edition = s.scholarshipEditions.get(id);
      const scholarship = edition && s.scholarships.get(edition.scholarshipId);
      return edition && scholarship && edition.reviewStatus === "published" ? { scholarship, edition } : null;
    },
    async listScholarships() {
      const ids = new Set(publishedScholarshipEditions().map((e) => e.scholarshipId));
      return [...s.scholarships.values()].filter((x) => ids.has(x.id));
    },
    async listScholarshipEditions() { return publishedScholarshipEditions(); },
    async listScholarshipLinks(f) {
      const pub = new Set(publishedScholarshipEditions().map((e) => e.id));
      return s.links.filter((l) => pub.has(l.scholarshipEditionId) && (!f?.programEditionId || l.programEditionId === f.programEditionId) && (!f?.scholarshipEditionId || l.scholarshipEditionId === f.scholarshipEditionId));
    },
    async listAdmissionPeriods() { return [...s.periods.values()]; },
    async buildPortalUrls(id) { const e = s.editions.get(id); return e ? portalUrls(s.templates, e) : null; },
    async upsertEdition(e) {
      const prev = s.editions.get(e.id);
      if (prev?.reviewStatus === "published") throw new AppError("conflict", "Published editions cannot be overwritten; create a new draft.");
      return admin.saveEditionDraft({ ...e, reviewStatus: "draft" }, "system");
    },
    async publishEdition(id, actorId) {
      const e = must(s.editions.get(id), "Edition");
      const p: ProgramEdition = { ...e, reviewStatus: "published", needsVerification: [], verifiedAt: now(), verifiedBy: actorId };
      s.editions.set(id, p);
      s.submissions.delete(id);
      await events()?.emitPublished(id, s.programs.get(e.programId)?.slug, actorId);
      return p;
    },
    async archiveScholarshipEdition(id) {
      const e = s.scholarshipEditions.get(id);
      if (e) s.scholarshipEditions.set(id, { ...e, reviewStatus: "archived" });
    },
  };
}
