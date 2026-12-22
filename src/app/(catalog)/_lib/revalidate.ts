import { revalidateTag } from "next/cache";

/**
 * Call from a Server Action / Route Handler when an edition is published, changed or archived
 * (`edition.published`). Marks the cached catalogue stale; the next visit regenerates (stale-while-revalidate).
 * Wired by WS-J2 (admin publish) and WS-D (ingestion publish).
 */
export function revalidateCatalog(opts: { editionId?: string; programSlug?: string } = {}): void {
  revalidateTag("catalog", "max");
  if (opts.editionId) revalidateTag(`edition:${opts.editionId}`, "max");
  if (opts.programSlug) revalidateTag(`program:${opts.programSlug}`, "max");
}
