# WS-0 status (branch ws-0/foundations)

## Done
- `src/contracts` v1 (Zod + inferred types, barrel `index.ts`): common, errors, accounts, profile, document-context, program (stable programme + edition, typed requirements, portal info, admission period), eligibility, scholarship (+ScholarshipRequirements), match, guide (blocks union, StepTemplate rules, Guide/Step), knowledge, notification, billing (Entitlements, Plan, UsageRecord, orders), ai (TaskKeys, Task, ModelRecord, Route), ingestion, chat-tools.
- Module skeletons for all 12 modules: `api.ts` (public interface), `fake.ts`, `fixtures.ts`, `real.ts` (placeholder), `index.ts` (`getX()` selects by `MODULE_<NAME>=fake|real`; default fake outside production). Owners replace `real.ts`/`index.ts` internals.
- ESLint (core rules, no plugin): other modules only via index.ts (alias and relative), no UI imports from modules, contracts is a leaf, SDKs only in their owner module (LLM→ai, payments→billing, email/SMS→notifications), no hard-coded model IDs outside `src/modules/ai`. Probes verified.
- `npm run check` = typecheck + lint + test + build; CI runs it; `CODEOWNERS`, `docs/rfc/`, `src/env.ts` extended, `.env.example`.
- Tests: fixtures validate against contracts; fake behaviour; module selection.

## Next
- Integrate: merge peer branches (order in BUILD_PLAN), regenerate lockfile, add `npm run eval -- all` to `check` once WS-Q merges.
- Replace CODEOWNERS handles with real teams.

## Blocked
- Nothing.

## Asks
- Peers: replace local `types.ts` with `@/contracts` re-exports; send NEEDs as Zod diffs.
- Build output printed a Next.js security-upgrade notice (`next upgrade --agent=security`); not run, owner to decide.
- Package.json: added scripts `check`, `test:watch`, and WS-A's `prisma:generate:legacy`, `db:seed`, `etl` (targets exist only after WS-A merges). New devDeps: none (tried eslint-plugin-boundaries v7, dropped for core rules).
