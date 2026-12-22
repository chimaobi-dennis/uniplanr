# WS-E matching: status

## Done (branch claude/matching-1520ba)
- Deterministic engine `src/modules/matching/*`: per-criterion `met|unmet|unverified` + reason codes, rolled up to `eligible|likely|unclear|not_eligible` (rollup rule in `eligibility.ts`). Info criteria (budget, documents) never change a verdict.
- Data tables (versioned `TABLES_VERSION`, all cross-scale/cross-test values `verified:false`): `data/{grades,language,fields,countries}.ts`. Engine never returns `met` from a conversion.
- Ranking `matchEditions`; scholarships `matchScholarshipsPure` (published link + typed criteria + programme verdict eligible|likely); teaser/full via entitlement in `real.ts`.
- Explain layer: injected `ExplainFn`, cache, guard against over/under-claiming, deterministic fallback; task def in `explain-task.ts`.
- Contract adapters (`adapters.ts`), `MatchingApi` real + fake (`real.ts`, `fake.ts`), engine tests, golden set: 60 profiles x 22 programmes, 102 cases (`evals/matching/`), `npm run eval -- matching` passes 100%; `evals/matching/golden.test.ts` in `npm test`. 1,000 editions < 50 ms (tested).
- Merged: ws-0/foundations, claude/test-harness-074e4c.

## Assumptions (check)
- Year-only inputs: test year -> 1 Jan; expected degree year -> 30 Jun; edition start = 31 Aug (autumn) / 15 Jan (spring); work-experience bands use lower/upper bounds (unverified in between).
- Contract gaps handled conservatively: unmappable scales (ects/swedish/custom) -> grade treated as not provided; free-text language exemptions -> unmet becomes unverified; `workExperienceYearsMin` treated as mandatory; `needsVerification` names mapped by keyword to unknown sections; non-SEK budgets/tuition ignored.
- Language-score concordance and grade-scale mappings are unverified placeholders: need an expert/source before flipping `verified`.

## Next
- Expert review of golden labels (currently author-labelled) and of equivalence tables.

## Asks
- WS-0: add optional `reasonCode`, `remediable`, `tablesVersion` to contract `CriterionResult` (machine-readable reasons); add `startDate`/`intake` to edition; `exemptNationalities`/English-medium exemption as typed fields on `LanguageRequirement`; `mandatory` on work experience.
- Catalog/WS-A: a source of published scholarship editions + `ScholarshipProgramLink` (`ScholarshipDataSource.listPublished`).
- Composition layer: register `MATCH_EXPLAIN_TASK` with ai gateway and wrap as `ExplainFn`; WS-L entitlements `features.scholarshipMatching` already consumed.
