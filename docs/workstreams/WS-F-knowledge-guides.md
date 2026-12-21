# WS-F Knowledge base and guide templates

**Mission:** correct, sourced knowledge of the Swedish master's process and the engine that turns it into a personal, dated plan.

**Owns:** `src/modules/knowledge/**`, `src/modules/guides/**`, `content/knowledge/**`, `content/step-templates/**`, `evals/guides/**`.

**Provides:** `searchKnowledge(query)`, `getEntry(id)`, `createGuide(profile, programs)`, `getGuide`, `completeStep`, `replan(guide, change)`, `computeDeadlines(guide)`.

**Knowledge base:** entries with `title, body, source_url, last_verified, owner, region, applies_to` covering: the central application portal and its rules, application rounds and intake dates, fees and exemptions, required documents and formats, grade/credit conversion notes, language requirements, SI and other scholarships, tuition and payment, residence permit steps and proof-of-funds rules, insurance, housing, arrival. **Every fact needs a source URL; unknown facts are marked `unverified`, never guessed.** Add a review job that flags entries older than N days. (Do not hard-code numbers from memory; they change yearly.)

**Steps are data (ADMIN_PLAN §3.6, T20):** the engine contains **no hard-coded steps**. It resolves templates by scope (global → destination → university → programme edition → scholarship, most specific wins, with override/hide/add), evaluates conditions against profile/plan/context, computes due dates from rules (fixed, relative to deadlines or other steps, with the deadline time-zone rule), applies dependencies, owner and entitlement gating, snapshots the template version into the guide, and supports **re-resolve with impact preview** (add/update open steps only; never touch completed steps or answers). Seed templates for the four default tracks are **data files loaded by seed**, not code. Provides `resolveTemplates(context)`, `previewTrack(context, sample)`, `publishVersion(templateId)`, `impact(templateId)`.

**Guide engine:** step templates with parameters, four tracks (Admission, Scholarships, Visa/Residence permit, Pre-arrival); **Admission, Visa and Pre-arrival are generated for everyone; the Scholarships track is generated only when `Entitlements.features.scholarshipMatching` is on** (Free users see its existence and the teaser count, not the steps), conditional steps by profile (for example non-EU tuition, language test missing), due dates computed backwards from programme/portal deadlines, programme-specific overrides (legacy `appSteps` and `appPortal` JSON map into this), progress and percent complete, re-planning when deadlines or requirements change.

**Portal steps:** the "add programmes to your application" step is generated per chosen edition with the portal link, the portal's programme limit, round dates, and a confirm action; step text comes from knowledge entries (portal login, basket, fee, document upload) with sources.

**Scholarship sub-plans:** generate from `ScholarshipRequirements`: apply step with link, one step per required document/essay/reference, deadlines from the scholarship (or relative to admission), dependency steps ("confirm admission status"), shown in the Scholarships track and on the timeline; only when the plan's entitlements include scholarship matching.

**Legacy-parity steps (LEGACY_PARITY S1–S3, M8, M9):** (1) **Decision step** in the Admission track: record admitted/rejected per programme and **accept one offer**, which unlocks and parameterises Visa and Pre-arrival for that edition; rejected → next-round/alternatives suggestions. (2) **Ranking and lock:** the portal-basket step carries each programme's `rank`, shows the order to add them in, and locks selection after the round deadline. (3) **Visa appointment** step with student-entered date/time/place driving an "event date" reminder. (4) Deadlines stored as **instant + institution IANA time zone**. (5) Step schema and types per M8; the scholarship track comes from `ScholarshipRequirements`, never hard-coded.

**Document steps:** each required document in a programme's plan is a step that links to the writing space (`documents`) and is marked ready when the student exports it. Knowledge entries include "what Swedish universities look for in an SOP/CV/motivation letter", each with sources.

**Rules from the legacy guide:** steps are actionable, link to official pages, the student does the action outside Uniplanr and returns to mark done; copy never implies Uniplanr submits or collects fees for the university.

**Targets:** T3 (every published programme yields a complete dated plan); T4 support (≥ 95% of chat answers cite an entry); tests for date computation (time zones, round boundaries); templates and KB are content files reviewed by the owner.

**Out of scope:** chat orchestration (WS-G), student UI (WS-I).
