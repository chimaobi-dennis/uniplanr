"use cache";
// Cached catalogue reads for the public pages. Revalidated on demand when an edition is published
// (see revalidate.ts) and at most hourly otherwise (ISR via Cache Components).
import { cacheLife, cacheTag } from "next/cache";
import { getCatalog } from "@/modules/catalog";
import type { EditionScholarship, PortalUrls } from "@/modules/catalog";
import type { ProgramEditionView, University } from "@/contracts";
import { pickCurrent } from "./search";

/**
 * `"use cache"` code runs in its own module realm in `next dev`, which cannot see what the instrumentation hook configured.
 * Real modules must therefore be configured from inside this realm too (idempotent; a no-op when every module is a fake).
 */
async function ready(): Promise<void> {
  // `next build` has no database and no configured container: these reads only run on demand at runtime (no generateStaticParams).
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const explicit = Object.entries(process.env).some(([k, v]) => k.startsWith("MODULE_") && v === "real");
  if (!explicit && process.env.NODE_ENV !== "production") return; // fakes need no configuring
  await (await import("@/composition")).startServer();
}

const STATUSES = ["open", "expected", "closed", "archived"] as const;

/**
 * Every published edition of every status. ~850 programmes is small enough to filter in memory.
 * TODO(catalog): move city/tuition/duration/deadline/scholarship filters server-side once the real catalog
 * implements the new ProgramSearchFilters fields (the fake only implements the old ones).
 */
export async function loadAllViews(): Promise<ProgramEditionView[]> {
  await ready();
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
  await ready();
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
  await ready();
  cacheLife("hours");
  cacheTag("catalog");
  const v = await getCatalog().resolveEdition(slugOrCode);
  return v && v.edition.reviewStatus === "published" ? v.program.slug : null;
}

/** Countries Uniplanr supports as study destinations (Admin > Countries), even before any university exists there. */
export async function loadStudyDestinations() {
  await ready();
  cacheLife("hours");
  cacheTag("catalog");
  return getCatalog().listStudyDestinations();
}

export async function loadUniversities(): Promise<University[]> {
  await ready();
  cacheLife("hours");
  cacheTag("catalog");
  const list = await getCatalog().listUniversities();
  return list.filter((u) => u.status === "active");
}

