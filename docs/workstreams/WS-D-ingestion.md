# WS-D Ingestion pipeline (scrape, extract, validate, review, publish)

**Mission:** keep the catalogue accurate with minimal admin effort and zero unreviewed publishing.

**Owns:** `src/modules/ingestion/**`, Inngest functions for ingestion, `evals/ingestion/**`.

**Consumes:** `catalog` write API, `contracts/ingestion`. **Provides:** `startIngestion(source)`, `listReviewItems()`, `approve/reject/edit(item)`, `scheduleRefresh()`, change-detection events.

**Pipeline (legacy had 2 stages; keep the idea, add rigor)**
1. **Discover:** per-university adapter lists programme URLs (start with the universities already in the legacy data; legacy listing import via JSON upload stays as a fallback).
2. **Fetch:** polite fetching (robots/terms, rate limit, caching, content hash).
3. **Extract:** LLM structured output into `ExtractedProgram` (Zod) with per-field **source quotes and confidence**; small model for bulk, escalate low-confidence fields.
4. **Validate:** deterministic checks (credits ↔ duration, deadline dates in the future, fee currency, language-score ranges, duplicate by programme code).
5. **Review queue:** side-by-side source vs extracted, field-level accept/edit, diff against the published version.
6. **Publish** to `catalog` (versioned), emit `program.changed` so guides and reminders can update.
7. **Roll-forward (annual):** given a target year/intake, clone last year's editions as drafts with time-sensitive fields marked `needs verification`, re-fetch sources, **match new listings to existing programmes by identity** (university + normalised name + level + language, not by code), send ambiguous matches to a queue, flag programmes missing this year, produce field-level diffs against the previous edition, bulk-accept expected changes (see ADMIN_PLAN §2.1). Old codes are kept in `program_code_history`.
   **AI tasks (ADMIN_PLAN §2.1a):** `ingest.match` resolves only ambiguous matches (exact/near-exact matches stay deterministic) and detects "renamed/discontinued" wording on university pages, always with quoted evidence; `ingest.summarize_diff` writes one-line per-programme summaries and **anomaly flags** (fee ±25%, earlier deadline, removed requirement, changed duration/credits, lowered language score). Rows with any anomaly are excluded from bulk-accept. Hash-unchanged pages are skipped. A run shows a **cost preview** and enforces a per-run budget cap. AI never publishes.
8. **Refresh:** scheduled re-crawl; hash change → new review item; deadline changes notify affected students (via WS-K).

**Targets:** A3, A4, A11, A12, A13, A14, T17 (roll-forward and code-change matching on a golden set); T5 (≥ 95% field accuracy on a labelled sample of ≥ 50 programmes; 0 auto-publish without review); idempotent re-runs; cost per programme tracked; failures retried with backoff and visible in admin.

**Document requirements:** extract each programme's required documents as typed `DocumentRequirement` records (type, required/optional, word or page limit, format, the university's own instructions, any rule on AI assistance, source quote) so the writing space can use them; unparseable ones go to review, never guessed.

**Two sources per programme:** `admissions_portal` (universityadmissions.se: defines editions, program code, admission period) and `university_page` (content), joined on `program_code + admission_period`; crawl the portal listing first. Start with a **spike** on terms/robots and any public data endpoint (the portal is a JS app), then headless-browser crawl, with the legacy paste/upload as permanent fallback. Nightly **link-health** job. See ADMIN_PLAN §2.3.

**SI PDF pipeline:** upload → deterministic table parse (AI `scholarship.extract` only if needed) → match to editions by code, then name+university → queue ambiguous/unmatched → diff vs last year → publish links with source/page. See ADMIN_PLAN §2.3a.

**Reuse and lanes (LEGACY_PARITY M4, M5):** the legacy repo's 29 saved portal listing pages and its parser/prompt are **test fixtures and golden data**; keep **facts** (source-quoted, validated) separate from **editorial copy** (AI-drafted, marked, human-approved, never used for eligibility).

**Scholarship requirements:** per scholarship edition fetch the funder page, guidelines, linked PDFs/forms and university scholarship page; extract typed `ScholarshipRequirements` (`application_mode`, apply URL, eligibility criteria, documents, essay prompts verbatim with limits, references, selection criteria, deadlines incl. dependency on admission, award, obligations) with source quotes and `unknown` flags (`scholarship.extract_requirements`). Copy-to-next-cycle and staleness like programmes. See ADMIN_PLAN §2.3b.

**Scholarships:** the same pipeline ingests scholarships (name, funder, amount/coverage, eligibility rules typed like programme requirements, programme/nationality restrictions, deadlines, source URL). Scholarship records carry the same provenance, confidence and review gates. Start with the sources the owner picks (REBUILD_PLAN §10, 3b); T12 depends on this data.

**Out of scope:** admin UI (WS-J consumes the API), eligibility logic (WS-E).
