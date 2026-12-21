# WS-H catalogue pages: status

**Done** (branch claude/catalogue-f78401, merged ws-0/foundations incl. 213c4bb)
- `/programs` (GET form, filters: text, field, city, language, intake, max tuition, max duration, deadline window, scholarship, sort; pagination 12/page), `/programs/[slug]` (key dates with time zone and late window, first instalment vs total, typed requirements, documents, rounds previous/next, scholarships from links + SI flag, editorial labelled, similar, JSON-LD Course + breadcrumbs, OG image), `/universities`, `/universities/[slug]`, `/study-destinations`, `/contact`, `/partnerships`, `/legal/privacy|terms` (placeholders; legacy had no text).
- sitemap.xml, `robots.txt` (route handler: robots.ts is only recognised at app root), absolute canonicals, unknown slug -> 404 + noindex.
- Legacy 301 map `_lib/legacy-redirects.ts` + route handlers `pages/[...path]`, `blog/[[...path]]`, `forum/[[...path]]`; test over 24 URLs. Detail URLs resolve slug or old code via catalog, else `/programs?q=`.
- Caching: `"use cache"` + `cacheTag("catalog")` (hourly); `revalidateCatalog()` in `_lib/revalidate.ts` for `edition.published`.
- Verified: typecheck, lint, 43 tests, `MODULE_CATALOG=fake next build`, curl smoke (200/301/404). Not run: Lighthouse (LCP/SEO/a11y) and a real catalog.

**Next**: server-side filters once the real catalog implements the new `ProgramSearchFilters`; Lighthouse pass with real data.

**Assumptions**: blog 301 -> `/guides/<slug>`, forum -> `/` (deferred features); legacy numeric detail ids cannot be mapped without the ETL id map; `/start?programme=<slug>&edition=<id>` (WS-G) and `/go/portal/<editionId>` (WS-I).

**Asks**
- WS-0/WS-C: `metadataBase` in root layout (OG images warn); the old `src/lib/sample-programs.ts` is still used by home components (WS-C) so I did not delete it; `src/components/programs/*` is now unused by routes.
- WS-0: `next build` needs `MODULE_CATALOG=fake` until the real catalog exists (production defaults to real).
- WS-C: header/footer links in `src/lib/links.ts` still point to the legacy site; new routes are /programs, /universities, /study-destinations, /partnerships, /contact, /legal/*.
