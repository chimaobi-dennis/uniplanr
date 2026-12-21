# WS-E Matching and eligibility

**Mission:** the most trustworthy part of the product: who is eligible, who is close, and why.

**Owns:** `src/modules/matching/**`, `evals/matching/**`.

**Consumes:** `catalog` (programmes and typed requirements), `contracts/profile`. **Provides:** `evaluateEligibility(profile, program)`, `matchPrograms(profile, filters)`, `explainMatch(profile, program)`.

**Design**
- **Deterministic engine:** per-criterion results (`met | unmet | unverified`) rolled into `eligible | likely | unclear | not_eligible`. Handles grade-scale conversion (country → comparable scale, table is data, versioned, sourced), language-test equivalence (IELTS/TOEFL/PTE/Duolingo/Cambridge, with "can still obtain by deadline"), prerequisite credits, degree-field equivalence, deadlines, tuition vs budget.
- **Ranking:** score among eligible by field fit, interest keywords, career goals, cost, intake; LLM used only for ranking nuance and natural-language explanations (cached), constrained to the engine's facts.
- Never states a verdict the engine did not produce; shows unmet/unverified criteria in the output.
- Legacy tiering (free keyword matching, premium AI re-rank) is dropped: **programme eligibility is correct and free for everyone**. The paid step is **scholarship matching**: `matchScholarships(profile, programs)` reuses the same engine over typed scholarship rules (nationality, level, field, programme list, GPA, deadline) and returns `{count, items}`; a scholarship applies only if it has a published `scholarship_program_link` to the programme edition **and** the student passes its typed criteria; `scholarshipTeaser(profile)` returns only the count for Free users (and is honest: it is the real count).
- Explanation and ranking LLM calls are metered through `billing.checkBudget`; cached explanations are free to re-serve.

**Deliverables:** engine + equivalence tables, ranking, explanation prompt + cache, 60 synthetic golden profiles with expert-labelled expected verdicts across ≥ 20 programmes (`evals/matching/golden/`), regression runner in CI.

**Targets:** T2, T12 (golden set of scholarship cases, 0 false "eligible" on hard constraints); T2 (0 false "eligible" on hard constraints; ≥ 90% overall agreement); pure functions, < 50 ms for 1,000 programmes; explanations cached; every verdict carries machine-readable reasons.

**Out of scope:** extracting the profile from chat (WS-G), scraping (WS-D).
