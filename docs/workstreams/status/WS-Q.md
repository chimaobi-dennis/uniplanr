# WS-Q status (branch claude/test-harness-074e4c)

## Done
- Merged ws-0/foundations (fa2e28b); buildProfile now returns contracts-validated StudentProfile.
- Eval harness `evals/_harness/**`: Zod dataset loader (jsonl/json), scorers (exact, setOverlap, numericTolerance, check, contains, forbids, llmJudge with injected judge, fakeJudge), runner (parallel, file cache, cost cap, thresholds), JSON+MD reports, CLI `npm run eval -- <suite|all>`; example suite `evals/_example`; README = the API.
- Playwright: `playwright.config.ts` (mobile 375 + desktop, webServer on :3100), `tests/e2e/smoke.e2e.ts`, axe helper, fake-auth helper stub, 8 journey skeletons (test.fixme).
- `tests/utils` (deterministic clock, synthetic profile/programme builders, TODO(contracts)); 15 unit tests.
- `.github/workflows/evals.yml` (nightly; fake needs no secrets; live is cost-capped, optional). `docs/security/checklist.md`.
- ANNOUNCEd harness to WS-D/F/E/N/K/L/0.

## Next
- Wire `npm run eval -- all` into check.
- Security eval suite, roll-forward/reminder/plan-gating/payment tests as module fakes land; launch-readiness report.

## Blocked
- Smoke test not run in a browser here: needs `npx playwright install chromium` (download), not done.

## Asks
- WS-0: add `npm run eval -- all` to `npm run check`; devDeps added by me: @playwright/test, @axe-core/playwright; scripts `eval`, `e2e`.
- WS-N: task key "eval.judge" for live judge; cost field from ai.run.
- WS-B/WS-0: server-side E2E auth hook DONE by WS-B (claude/accounts-83573c, cookie `uniplanr-e2e-session`=role).

## Peer deliveries (to consume at integration, after merge to main)
- WS-E: evals/matching on claude/matching-1520ba, 102/102 pass (suite lives there).
- WS-K: createNotificationsHarness on claude/notifications-6573ad@09035f3 for reminder tests (T15); examples in its `__tests__/service.test.ts`.
- WS-B: e2e auth hook on claude/accounts-83573c@4c809cd; outbox route requested.
- WS-L: createFakeBilling on claude/billing-0d79a5@76eb478 (plan-gating, budget tests); OrderService.handleWebhook + signed fixtures for payment tests.
- WS-N: eval.judge task + costMicroUsd; evals/ai on claude/ai-gateway-fa164e.
