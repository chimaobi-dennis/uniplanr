/**
 * Paginated lists for the admin catalogue screens (universities, programmes, editions) and the "what will this merge touch" numbers.
 * This file is the in-memory version: it reads through the catalogue service and slices. On a database, `catalog-lists-sql.ts` replaces
 * every method with a query that filters, counts and pages in SQL (skip/take + count), so a page never loads the whole catalogue.
 */
import type { Program, ProgramEditionView, University } from "@/contracts";

export const PAGE_SIZES = [25, 50, 100, 200] as const;
export const DEFAULT_PAGE_SIZE = 50;
export interface Paging { page: number; pageSize: number }
export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number; pages: number }

type Raw = string | string[] | undefined;
const first = (v: Raw) => (Array.isArray(v) ? v[0] : v);
/** Reads `page` and `pageSize` from the URL. Anything odd falls back to page 1 / the default size; the size is one of PAGE_SIZES. */
export function parsePaging(sp: { page?: Raw; pageSize?: Raw }, defaultSize: number = DEFAULT_PAGE_SIZE): Paging {
  const page = Number(first(sp.page)), size = Number(first(sp.pageSize));
  return {
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    pageSize: (PAGE_SIZES as readonly number[]).includes(size) ? size : defaultSize,
  };
}
/** Page count and the page actually shown: a page past the end becomes the last page. */
export function clampPage(total: number, p: Paging): { page: number; pages: number; skip: number } {
  const pages = Math.max(1, Math.ceil(total / p.pageSize));
  const page = Math.min(Math.max(1, p.page), pages);
  return { page, pages, skip: (page - 1) * p.pageSize };
}
export function pageOf<T>(all: T[], p: Paging): Paged<T> {
  const { page, pages, skip } = clampPage(all.length, p);
  return { items: all.slice(skip, skip + p.pageSize), total: all.length, page, pageSize: p.pageSize, pages };
}

export interface EditionListFilter {
  q?: string; status?: string; review?: string;
  /** Catalogue contributors: only editions this user submitted, plus published ones. */
  ownOrPublishedFor?: string;
}
export interface EditionListRow { id: string; programName: string; universityName: string; programCode?: string; intakeTerm: string; academicYear: number; status: string; reviewStatus: string; applicationDeadline?: string }
export interface ProgrammeListRow { id: string; name: string; slug: string; universityName: string; level: string; field: string; status: string }
export interface UniversityListRow { id: string; name: string; universityCode?: string; city?: string; ranking?: number; partnership: boolean; status: string; programmes: number }
export interface MergeSide { id: string; name: string; detail?: string }
export interface MergeImpact { keep: MergeSide; drop: MergeSide; /** Records that move to the surviving one: editions for a programme merge, programmes for a university merge. */ moving: number }

export interface CatalogLists {
  editions(f: EditionListFilter, p: Paging): Promise<Paged<EditionListRow>>;
  programmes(f: { q?: string }, p: Paging): Promise<Paged<ProgrammeListRow>>;
  universities(f: { q?: string }, p: Paging): Promise<Paged<UniversityListRow>>;
  /** Id and name of every university, for pickers. */
  universityOptions(): Promise<{ id: string; name: string }[]>;
  /** Editions that are not published yet: the most a bulk publish could touch. */
  unpublishedEditionCount(): Promise<number>;
  /** Null when either record does not exist or both are the same. */
  programmeMergeImpact(keepId: string, dropId: string): Promise<MergeImpact | null>;
  universityMergeImpact(keepId: string, dropId: string): Promise<MergeImpact | null>;
}

/** The part of the catalogue service the lists read. */
export interface CatalogListSource {
  listAllEditions(): Promise<ProgramEditionView[]>;
  listPrograms(): Promise<Program[]>;
  listAllUniversities(): Promise<University[]>;
  getEditionAdmin(id: string): Promise<{ submission: { submittedBy?: string } } | null>;
}

const has = (hay: string, needle?: string) => !needle?.trim() || hay.toLowerCase().includes(needle.trim().toLowerCase());

export function createCatalogLists(source: () => CatalogListSource): CatalogLists {
  return {
    async editions(f, p) {
      const all = await source().listAllEditions();
      let rows = all.filter((v) => (!f.status || v.edition.status === f.status) && (!f.review || v.edition.reviewStatus === f.review)
        && has(`${v.program.name} ${v.edition.programCode ?? ""} ${v.university.name}`, f.q));
      if (f.ownOrPublishedFor) {
        const mine = await Promise.all(rows.map(async (v) => v.edition.reviewStatus === "published" || (await source().getEditionAdmin(v.edition.id))?.submission.submittedBy === f.ownOrPublishedFor));
        rows = rows.filter((_, i) => mine[i]);
      }
      const page = pageOf(rows, p);
      return {
        ...page, items: page.items.map((v) => ({
          id: v.edition.id, programName: v.program.name, universityName: v.university.name, programCode: v.edition.programCode, intakeTerm: v.edition.intakeTerm, academicYear: v.edition.academicYear,
          status: v.edition.status, reviewStatus: v.edition.reviewStatus, applicationDeadline: v.edition.deadlines.application?.at,
        })),
      };
    },
    async programmes(f, p) {
      const [programs, unis] = await Promise.all([source().listPrograms(), source().listAllUniversities()]);
      const uni = new Map(unis.map((u) => [u.id, u.name]));
      const rows = programs.map((x) => ({ id: x.id, name: x.name, slug: x.slug, universityName: uni.get(x.universityId) ?? "", level: x.level, field: x.field, status: x.status }))
        .filter((r) => has(`${r.name} ${r.slug} ${r.universityName}`, f.q));
      return pageOf(rows, p);
    },
    async universities(f, p) {
      const [unis, programs] = await Promise.all([source().listAllUniversities(), source().listPrograms()]);
      const count = new Map<string, number>();
      for (const x of programs) count.set(x.universityId, (count.get(x.universityId) ?? 0) + 1);
      const rows = unis.filter((u) => has(`${u.name} ${u.universityCode ?? ""} ${u.city ?? ""}`, f.q))
        .map((u) => ({ id: u.id, name: u.name, universityCode: u.universityCode, city: u.city, ranking: u.ranking, partnership: u.partnership, status: u.status, programmes: count.get(u.id) ?? 0 }));
      return pageOf(rows, p);
    },
    async universityOptions() { return (await source().listAllUniversities()).map((u) => ({ id: u.id, name: u.name })); },
    async unpublishedEditionCount() { return (await source().listAllEditions()).filter((v) => v.edition.reviewStatus !== "published").length; },
    async programmeMergeImpact(keepId, dropId) {
      if (!keepId || keepId === dropId) return null;
      const [programs, unis, editions] = await Promise.all([source().listPrograms(), source().listAllUniversities(), source().listAllEditions()]);
      const keep = programs.find((x) => x.id === keepId), drop = programs.find((x) => x.id === dropId);
      if (!keep || !drop) return null;
      const side = (x: Program): MergeSide => ({ id: x.id, name: x.name, detail: [x.slug, unis.find((u) => u.id === x.universityId)?.name].filter(Boolean).join(" · ") });
      return { keep: side(keep), drop: side(drop), moving: editions.filter((v) => v.edition.programId === dropId).length };
    },
    async universityMergeImpact(keepId, dropId) {
      if (!keepId || keepId === dropId) return null;
      const [unis, programs] = await Promise.all([source().listAllUniversities(), source().listPrograms()]);
      const keep = unis.find((u) => u.id === keepId), drop = unis.find((u) => u.id === dropId);
      if (!keep || !drop) return null;
      const side = (u: University): MergeSide => ({ id: u.id, name: u.name, detail: [u.universityCode, u.city].filter(Boolean).join(" · ") || undefined });
      return { keep: side(keep), drop: side(drop), moving: programs.filter((x) => x.universityId === dropId).length };
    },
  };
}
