/**
 * 301 map from every legacy URL pattern (legacy routes/web.php: /pages/*, /blog/*, /forum/*).
 * Pure and synchronous so it is testable over a URL list; route handlers under
 * pages/, blog/ and forum/ apply it. `lookup` asks the handler to try the catalog first
 * (slug or portal programme code) and fall back to `to`.
 */
export interface LegacyTarget {
  to: string;
  /** Programme slug or code to resolve through catalog.resolveEdition; if found -> /programs/<slug>. */
  lookup?: string;
}

const STATIC: Record<string, string> = {
  "/pages/programs": "/programs",
  "/pages/admissions": "/programs",
  "/pages/scholarships": "/programs?scholarship=1",
  "/pages/study-destinations": "/study-destinations",
  "/pages/university/partnerships": "/partnerships",
  "/pages/legal/terms-conditions": "/legal/terms",
  "/pages/legal/privacy-policy": "/legal/privacy",
  "/pages/documents/contact-us": "/contact",
  "/blog": "/guides",
  "/blog/home": "/guides",
  "/forum": "/",
  "/forum/home": "/",
};

/** Query keys the legacy programme-detail page may have used to identify a programme. */
const DETAIL_KEYS = ["slug", "code", "programCode", "program_code", "program", "programId", "program_id", "id", "name"];

function normalize(pathname: string): string {
  const p = pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "").toLowerCase();
  return p === "" ? "/" : p;
}

export function resolveLegacyUrl(pathname: string, search: URLSearchParams | string = ""): LegacyTarget | null {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const path = normalize(pathname);

  if (path === "/pages/program-details/programs") {
    for (const k of DETAIL_KEYS) {
      const v = params.get(k)?.trim();
      if (v) return { to: `/programs?q=${encodeURIComponent(v)}`, lookup: v };
    }
    return { to: "/programs" };
  }
  if (path === "/pages/programs") {
    const q = params.get("search") ?? params.get("q");
    return { to: q ? `/programs?q=${encodeURIComponent(q)}` : "/programs" };
  }
  if (STATIC[path]) return { to: STATIC[path]! };

  // /pages/study-destinations/<anything> -> the list (destination detail pages are not carried over)
  if (path.startsWith("/pages/study-destinations/")) return { to: "/study-destinations" };
  // /blog/<slug>, /blog/category/<slug>, /blog/tag/<slug> -> guides
  if (path.startsWith("/blog/category/") || path.startsWith("/blog/tag/")) return { to: "/guides" };
  if (path.startsWith("/blog/")) return { to: `/guides/${path.slice("/blog/".length)}` };
  // forum is deferred: send visitors home rather than a 404
  if (path.startsWith("/forum/")) return { to: "/" };
  return null;
}
