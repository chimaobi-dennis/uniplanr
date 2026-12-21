# WS-N AI gateway: status

**Branch:** claude/ai-gateway-fa164e · **Owns:** `src/modules/ai/**`, `evals/ai/**`

## Done
- `ai.run / ai.stream / ai.registerHandler / ai.listTasks` (`src/modules/ai/index.ts`); `createGateway`, `createTestGateway` (fakes for other modules' tests, `src/modules/ai/testing.ts`).
- ProviderAdapter + Anthropic/OpenRouter on the AI SDK (`ai@7`, `@ai-sdk/anthropic`, `@openrouter/ai-sdk-provider`), env key by name only; FakeProvider.
- Registry behind `AiRegistryRepository` (in-memory); route versions, rollback, canary, per-plan overrides; capability validation.
- Task catalogue (22 keys incl. `eval.judge`); fallback chain, one same-model retry, circuit breaker + `onOpen` alert hook, JSON validate + one repair, stream fallback before first token only, metering in micro-USD, `BudgetPort` (checkBudget/recordUsage), per-run cap (`ctx.runBudget`), daily ceiling, kill switch.
- Admin services (`createAiAdmin`): provider/model CRUD, `syncOpenRouterModels` (fixture), `testModel` vs golden set + baseline, draft/promote/rollback routes, health, usage summary, settings, audit.
- Privacy: no prompts/outputs in logs or usage rows, `redact`, retention flags, OpenRouter vendor allow-list, 1h time-boxed redacted debug sample.
- 25 vitest tests (failover <3s, hung primary, breaker, disabled model, cost exactness, budgets).

## Next
- Prisma repository once WS-A's tables are merged (AiProvider/AiModel/AiRoute/AiRouteVersion/AiUsage); map micro-USD, route status `canary`.
- Tools passthrough for `chat.main` (capability is enforced; tool-call plumbing lands with WS-G).
- Lint rule (WS-0) forbidding provider SDK imports / model ids outside `src/modules/ai`.
- `embed` task not included (text adapters only).

## Blocked
- None.

## Asks
- WS-0: add `eval.judge` to `TaskKeys`; contracts `Task.latencyClass` is `standard`, mine matches. Align local `src/modules/ai/types.ts` to contracts at merge.
- WS-A: AiRouteVersion needs a `note`, `createdBy`; AiRoute status values `draft|testing|active|superseded`; a table for test reports (modelId, taskKey, passRate, cost, p50/p95, at) and gateway settings (kill switch, daily ceiling, debug sample).
- WS-L: implement `BudgetPort` (`checkBudget({userId,plan,taskKey,estimatedCostMicroUsd})`, `recordUsage(UsageRecord)`).
- Seed prices in `seed.ts` are placeholders; owner confirms in admin.

## Dependencies added
`ai`, `@ai-sdk/anthropic`, `@openrouter/ai-sdk-provider`.
