"use cache";
// Cached catalogue reads for the public pages. Revalidated on demand when an edition is published
// (see revalidate.ts) and at most hourly otherwise (ISR via Cache Components).
import { cacheLife, cacheTag } from "next/cache";
import { getCatalog } from "@/modules/catalog";
import type { EditionScholarship, PortalUrls } from "@/modules/catalog";
import type { ProgramEditionView, University } from "@/contracts";
import { pickCurrent } from "./search";

const STATUSES = ["open", "expected", "closed", "archived"] as const;

/**
 * Every published edition of every status. ~850 programmes is small enough to filter in memory.
 * TODO(catalog): move city/tuition/duration/deadline/scholarship filters server-side once the real catalog
 * implements the new ProgramSearchFilters fields (the fake only implements the old ones).
 */
export async function loadAllViews(): Promise<ProgramEditionView[]> {
  cacheLife("hours");
  cacheTag("catalog");
  const catalog = getCatalog();
  const out: ProgramEditionView[] = [];
  let cursor: string | undefined;
  do {
    const page = await catalog.searchEditions({ status: [...STATUSES] }, { limit: 200, cursor });
    out.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return out.filter((v) => v.edition.reviewStatus === "published" && v.program.status === "active" && v.university.status === "active");
}

export async function loadProgramBySlug(slug: string): Promise<{ views: ProgramEditionView[]; portal: PortalUrls | null; currentId: string; scholarships: EditionScholarship[] } | null> {
  cacheLife("hours");
  cacheTag("catalog", `program:${slug}`);
  const catalog = getCatalog();
  const all = await loadAllViews();
  const views = all.filter((v) => v.program.slug === slug);
  if (views.length === 0) {
    // Old programme code or slug alias (code history) -> let the caller redirect.
    return null;
  }
  const currentId = pickCurrent(views)[0]!.edition.id;
  cacheTag(`edition:${currentId}`);
  const [portal, scholarships] = await Promise.all([catalog.buildPortalUrls(currentId), catalog.listScholarshipsForEdition(currentId)]);
  return { views, portal, currentId, scholarships };
}

/** Resolves a slug or an old portal programme code to the canonical slug, or null. */
export async function resolveSlug(slugOrCode: string): Promise<string | null> {
  cacheLife("hours");
  cacheTag("catalog");
  const v = await getCatalog().resolveEdition(slugOrCode);
  return v && v.edition.reviewStatus === "published" ? v.program.slug : null;
}

export async function loadUniversities(): Promise<University[]> {
  cacheLife("hours");
  cacheTag("catalog");
  const list = await getCatalog().listUniversities();
  return list.filter((u) => u.status === "active");
}
