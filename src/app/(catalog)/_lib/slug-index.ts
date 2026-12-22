import { getCatalog } from "@/modules/catalog";
import { universitySlug } from "./format";

/**
 * Which programme and university slugs exist right now, for the proxy. Cache Components sends the prerendered shell (a 200)
 * before a page can call notFound(), so an unknown slug must be rejected before rendering to get a real 404.
 * Reads the catalogue directly (not a "use cache" function), refreshed at most every 60 s per process.
 */
const TTL_MS = 60_000;
let snapshot: { at: number; programs: Set<string>; universities: Set<string> } | undefined;
let inflight: Promise<NonNullable<typeof snapshot>> | undefined;

async function load(): Promise<NonNullable<typeof snapshot>> {
  const catalog = getCatalog();
  const programs = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await catalog.searchEditions({ status: ["open", "expected", "closed", "archived"] }, { limit: 200, cursor });
    for (const v of page.items) if (v.edition.reviewStatus === "published" && v.program.status === "active" && v.university.status === "active") programs.add(v.program.slug);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  const universities = new Set((await catalog.listUniversities()).filter((u) => u.status === "active").map(universitySlug));
  return { at: Date.now(), programs, universities };
}

/** `true` / `false` when known; `null` when the catalogue cannot be read (the page then decides, as before). */
export async function slugExists(kind: "program" | "university", slug: string): Promise<boolean | null> {
  try {
    if (!snapshot || Date.now() - snapshot.at > TTL_MS) snapshot = await (inflight ??= load().finally(() => { inflight = undefined; }));
    return (kind === "program" ? snapshot.programs : snapshot.universities).has(slug);
  } catch { return null; }
}
