# WS-H Public catalogue pages

**Mission:** SEO-strong, fast public pages that funnel visitors into the chat.

**Owns:** `src/app/(catalog)/**` (`/programs`, `/programs/[slug]`, `/universities`, `/universities/[slug]`, `/study-destinations`, sitemap/robots/OG), plus the marketing home content with WS-C.

**Consumes:** `catalog`, `matching` (optional "check my eligibility" CTA), `knowledge`. **Provides:** pages only.

**Deliverables:** server-side search, filters and pagination over the real catalogue (field, city, tuition, duration, language, intake, deadline); programme detail with typed requirements, deadlines, tuition, documents, similar programmes, JSON-LD; university pages; "Ask Uniplanr about this programme" opening the chat with context; sitemap, canonical URLs, OG images; **301 map from every legacy URL** (`/pages/programs`, `/pages/program-details/programs?…`, `/blog/…`, `/forum/…`).

**Also:** programme pages show the two official sources (university page, portal page), the current admission round, and "Add to my application" via the redirect; scholarships section from `scholarship_program_link`.

**Legacy parity (S13, S14):** show late-application window, first-instalment vs total tuition, ranking, study pace, editorial sections (marked as editorial); reviews/ratings deferred. Legacy match percentage is not carried over (verdict + fit reasons instead).

**Targets:** LCP < 2.5 s; Lighthouse SEO and a11y ≥ 95; pages statically generated or cached with revalidation on `program.changed`; the unknown-slug 404 (a legacy bug) handled; redirects tested against a URL list.

**Starting point:** `/programs` and `/programs/[slug]` exist on sample data; replace the sample source with `catalog` calls.
