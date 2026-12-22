import type { EventBus } from "./events";

export type RevalidateFn = (tag: string) => void | Promise<void>;

/** Tags used by the catalogue pages (WS-H `(catalog)/_lib/revalidate.ts`): "catalog", `edition:<id>`, `program:<slug>`. */
export function catalogTags(p: { editionId?: string; programSlug?: string }): string[] {
  return ["catalog", ...(p.editionId ? [`edition:${p.editionId}`] : []), ...(p.programSlug ? [`program:${p.programSlug}`] : [])];
}

/** Next 16 `revalidateTag(tag, profile)`; loaded lazily because next/cache only works inside a Next server. */
export const nextRevalidate: RevalidateFn = async (tag) => {
  const { revalidateTag } = await import("next/cache");
  revalidateTag(tag, "max");
};

/** `edition.published|changed` -> mark the catalogue stale (stale-while-revalidate). */
export function wireCatalogRevalidation(bus: EventBus, revalidate: RevalidateFn = nextRevalidate): () => void {
  const handler = async (p: { editionId: string; programSlug?: string }) => {
    for (const tag of catalogTags(p)) await revalidate(tag);
  };
  const offs = [bus.on("edition.published", handler), bus.on("edition.changed", handler)];
  return () => offs.forEach((o) => o());
}
