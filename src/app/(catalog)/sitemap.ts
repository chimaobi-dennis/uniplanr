import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { loadAllViews, loadUniversities } from "./_lib/data";
import { universitySlug } from "./_lib/format";
import { pickCurrent } from "./_lib/search";
import { absUrl } from "./_lib/site";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection(); // built per request from the live catalogue, never frozen at build time
  const [all, unis] = await Promise.all([loadAllViews(), loadUniversities()]);
  const staticPaths = ["/", "/programs", "/universities", "/study-destinations", "/partnerships", "/contact", "/legal/privacy", "/legal/terms"];
  return [
    ...staticPaths.map((p) => ({ url: absUrl(p), changeFrequency: "weekly" as const, priority: p === "/" ? 1 : 0.6 })),
    ...unis.map((u) => ({ url: absUrl(`/universities/${universitySlug(u)}`), changeFrequency: "weekly" as const, priority: 0.6 })),
    ...pickCurrent(all).map((v) => ({
      url: absUrl(`/programs/${v.program.slug}`),
      lastModified: v.edition.verifiedAt ? new Date(v.edition.verifiedAt) : undefined,
      changeFrequency: "daily" as const,
      priority: v.edition.status === "open" ? 0.9 : 0.6,
    })),
  ];
}
