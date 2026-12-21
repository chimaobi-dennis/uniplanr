# WS-N AI gateway (providers, models, task routing, fallbacks)

**Mission:** every LLM call in the product goes through one gateway whose models and routing the admin controls. See REBUILD_PLAN §3.1.

**Owns:** `src/modules/ai/**`, `evals/ai/**`, prompt templates in `src/modules/*/prompts/` (review only; each module owns its own prompts), seed data for providers/models/routes.

**Wave:** 0–1 (chat, ingestion, documents and matching all depend on it). Ship the fake and the `ai.run` signature in Wave 0.

**Provides:** `ai.run(task, input, ctx)` (structured output, tools, streaming variants), `ai.stream(task, ...)`, `ai.listTasks()`, admin services: provider/model CRUD, `syncOpenRouterModels()`, `testModel(modelId, task)`, route CRUD with versions and rollback, canary, health and usage queries. Contracts: `Task`, `Route`, `ModelRecord`, `UsageRecord`.

**Deliverables**
1. **Provider adapters** on the AI SDK: Anthropic and OpenRouter, behind a `ProviderAdapter` interface; keys from env/secret store referenced by name; a fake provider for tests.
2. **Registry tables** (WS-A): `ai_provider`, `ai_model` (capabilities, price per Mtok, status), `ai_route` (task → primary, ordered fallbacks, params, per-plan overrides, canary %), `ai_route_version`, `ai_usage`.
3. **Task catalogue** in code with capability requirements (tools, structured output, vision, latency class); the gateway rejects a route whose models do not meet them.
4. **Fallback engine:** classify errors (rate limit, overload, timeout, content/format failure, auth), retry with backoff on the same model once where sensible, then next fallback; pre-first-token fallback for streams; **circuit breaker** with cooldown and an alert; structured-output validation with one repair retry.
5. **Metering:** token and cost per call using the model's price, recorded to `ai_usage` and exposed to billing (`checkBudget`/`recordUsage`) and the admin cost dashboard; per-call max tokens; per-user and global ceilings.
6. **Safe rollout:** `draft → test → active`; the test runner executes the task's golden set and reports pass rate, cost and latency vs the current primary; route changes versioned, audited, one-click rollback.
7. **Privacy controls:** no PII in logs, configurable provider data-retention flags, OpenRouter provider allow-list, request/response logging off by default with an admin-toggled, time-boxed debug sample (redacted).
8. **Lint rule:** forbid importing provider SDKs or hard-coding model IDs outside `src/modules/ai/**`.

**Seed tasks:** `steps.generate` and `steps.improve` (admin step builder; structured output into the `StepTemplate` schema with source quotes; draft only).

**Seed tasks (earlier):** the catalogue in REBUILD_PLAN §3.1 incl. `ingest.match` and `ingest.summarize_diff` (batch class, cheap default, evidence-returning structured output).

**Targets:** E9, T13, E8; failover from a deliberately broken primary to a fallback in < 3 s and the user sees no error (non-stream) or a clean retry (stream); disabling a model in admin takes effect in < 60 s; cost per call within 1% of provider-reported usage on a sample; 100% of LLM calls carry a task key and usage record.

**Out of scope:** prompt content (owning modules), eligibility logic, the admin screens themselves (WS-J builds the UI on this module's services).
