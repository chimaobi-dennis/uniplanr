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
7. **Refresh:** scheduled re-crawl; hash change → new review item; deadline changes notify affected students (via WS-K).

**Targets:** T5 (≥ 95% field accuracy on a labelled sample of ≥ 50 programmes; 0 auto-publish without review); idempotent re-runs; cost per programme tracked; failures retried with backoff and visible in admin.

**Document requirements:** extract each programme's required documents as typed `DocumentRequirement` records (type, required/optional, word or page limit, format, the university's own instructions, any rule on AI assistance, source quote) so the writing space can use them; unparseable ones go to review, never guessed.

**Scholarships:** the same pipeline ingests scholarships (name, funder, amount/coverage, eligibility rules typed like programme requirements, programme/nationality restrictions, deadlines, source URL). Scholarship records carry the same provenance, confidence and review gates. Start with the sources the owner picks (REBUILD_PLAN §10, 3b); T12 depends on this data.

**Out of scope:** admin UI (WS-J consumes the API), eligibility logic (WS-E).
