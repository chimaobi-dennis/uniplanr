# WS-0 Lead / integrator

**Mission:** make parallel work safe. Own the contracts, the rails, and the merge queue.

**Owns:** `src/contracts/**`, `eslint.config.mjs` (boundary rules), `.github/**`, `package.json`, `docs/**` (except status files), `AGENTS.md`.

**Wave 0 deliverables (M0)**
1. `src/contracts/` v1 (Zod + inferred types): `profile`, `program` (incl. typed `requirements`, `intakes`, `deadlines`), `eligibility` (`EligibilityVerdict`, `CriterionResult`), `match`, `guide` (`Guide`, `Track`, `Step`, `StepTemplate` as **a discriminated union of content blocks** (richText, video, alert, buttons, form, documentChecklist, programmePicker, notes, linkList) plus rules (scope, conditions, dueDateRule, completionRule, dependencies, owner, gating, version)), `knowledge`, `chat-tools`, `ingestion` (`RawProgram`, `ExtractedProgram`, `ReviewItem`), `scholarship` (typed eligibility rules, amounts, deadlines, sources), `document-context` (`DocumentContext`, `DocumentRequirement`, `DocumentProject`), `notification` (channels: `email | in_app | sms`, reminder rules, delivery receipt), `billing` (incl. `Entitlements`, `Plan`, `UsageRecord`), `errors`.
2. Module skeleton `src/modules/<name>/index.ts` for all modules with the public function signatures and an **in-memory fake** + fixtures (synthetic data only). Selected by env `MODULE_<NAME>=fake|real`.
3. `eslint-plugin-boundaries` config: modules import each other only via `index.ts`; `app/` may not import module internals.
4. `npm run check` = typecheck + lint + unit tests + build; CI runs it on every PR; nightly job for evals.
5. Provision: Supabase (EU region) staging project, Inngest, Sentry, Vercel env wiring; zod-validated `env.ts` extended.
6. `docs/rfc/` template and a CODEOWNERS file mapping owned paths to workstreams.

**Ongoing:** review RFCs, merge queue, weekly integration check, keep `REBUILD_PLAN.md` targets table current.

**Targets:** M0 gate (empty wired app passes `npm run check`; every module has stub + fake). Zero merged PRs that edit another workstream's paths without approval.
