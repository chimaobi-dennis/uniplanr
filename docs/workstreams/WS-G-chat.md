# WS-G Chat agent (the heart of the product)

**Mission:** the conversation that takes a student from "hello" to a correct, personal plan.

**Owns:** `src/modules/chat/**`, `src/app/(chat)/**` (`/start`, `/chat/[id]`), `evals/chat/**`.

**Consumes (via index.ts, fakes first):** `matching`, `catalog`, `guides`, `knowledge`, `accounts`, `documents`, `notifications`. **Provides:** streaming chat route, conversation store, memory, tool registry.

**Deliverables**
1. **Orchestrator** on the AI SDK: system prompt (tone and phrase rules from the legacy guide, scope limits, refusal rules), tool loop, streaming, retries, model tiering via config, per-conversation token budget.
2. **Tools** exactly as in `contracts/chat-tools.ts` (profile updates are structured and validated; the agent asks only for missing fields).
3. **Profile extraction** from free text and uploaded transcripts (documents flow via WS-M) with confirm-before-save for uncertain values.
4. **Rich UI**: tool results render as cards in-thread; a side panel shows profile → matches → plan live. Mobile layout with bottom sheet.
5. **Memory:** summarised long-term memory per user; conversation resume; anonymous → account claim hooks (WS-B).
6. **Document writing hand-off:** "help me write my SOP for X" (or a tap on a plan step) calls `startDocument(programId, type)` from `documents` (WS-M), which loads the programme context; the agent can run the short interview inline, then deep-links to the editor. Plan limits come from `Entitlements.documents`; the agent explains limits plainly and never drafts when no slot is available.
7. **Entitlements and budget:** every tool call carries `Entitlements`; gated tools return an `upgrade` hint instead of data (for example `findScholarships` returns the teaser count on Free). Tokens are metered per call via `billing`; when the budget is exhausted the agent degrades to knowledge-base/template answers, never cuts a reply mid-stream, keeps the plan usable and offers the upgrade once. The model never decides access.
8. **Support and moderation (S6–S8):** input cap 1000 characters, 10-turn history window (configurable), abuse moderation via cheap `classify` task that fails closed for abusive input; frustration/"human" detection hands off to the configured support channel (hours with time zone, WhatsApp/email), distinct from the paid advisor; history list, per-session view and transcript download (feeds GDPR export). Backlog: `visa.mock_interview`.
9. **Safety and scope:** never claims to submit applications; says "verify on the official page" when knowledge is stale or missing; no legal guarantees about visas; prompt-injection hardening for tool results and uploaded documents; PII-safe logging.
10. **Evals** (`evals/chat`): scripted student personas, grounding and tone checks, tool-call correctness, refusal cases, cost and latency tracking; nightly CI.

**Targets:** T13; T1 (onboarding ≤ 12 turns), T4 (grounded ≥ 95%), E3 (first token p95 < 2 s), E4, E8; zero tool calls with unvalidated input.

**Out of scope:** matching logic (WS-E), plan logic (WS-F), visual primitives (WS-C).
