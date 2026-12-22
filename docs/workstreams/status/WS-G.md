# WS-G chat — status

## Done (branch claude/chat-325328)
- `src/modules/chat`: orchestrator (text-protocol tool loop over `ai.stream`, max 6 steps, retry once before first token, streaming), system prompt (legacy tone/phrases, scope, grounding), all 16 contract tools (Zod-validated, entitlement-aware `upgrade` hints, untrusted-fenced results), profile extraction with confirm-before-save, summarised memory (facts + LLM every 4 turns), in-memory store, safety (1000-char cap, 10-turn window, `classify` moderation fail-closed, frustration -> support handoff with hours, scope refusals, PII-safe logger, rate limit), budget degrade (knowledge-base answer, one upgrade offer), GDPR hooks (`exportUserData`, `deleteUserData`, `claimConversations`, WS-B `registerParticipant`).
- Routes: `POST /api/chat` (NDJSON stream), `GET /api/chat`, `GET /api/chat/[id]`, `GET /api/chat/[id]/transcript` (download).
- UI: `/start`, `/chat` (history), `/chat/[id]` (resume); thread, tool cards, live side panel (profile -> matches -> plan), mobile bottom sheet. Local components in `src/app/(chat)/_components` (WS-C chat components were not on the foundations branch).
- Tests: 24 unit tests (`src/modules/chat/__tests__`); evals: `evals/chat` (11 scripted cases, passes on WS-Q harness in fake mode).
- Commands: `npm run typecheck`, `npm run lint`, `npm test` pass; `npx tsx evals/_harness/cli.ts chat` passes (harness from claude/test-harness-074e4c, not merged here).

## Next
- Swap local UI for WS-C `ChatShell/MessageBubble/ToolCard/SidePanel` (one adapter: `(chat)/_components`).
- Live evals (grounding/tone via `eval.judge`), native tool-calling if WS-N adds it (swap `llm.ts` only).
- Prisma `ConversationStore` when WS-A chat tables exist; shared rate limiter.

## Blocked
- None.

## Asks
- WS-N: register handlers `chat.main`, `chat.light`, `profile.extract`, `classify` with prompts from chat (inputs `{system,messages}` / `{instructions,...}`); `ai` types still differ from `AiApi` contract (adapter in `chat/llm.ts`). Gateway meters usage itself; chat does not double-record.
- WS-A: tables `chat_conversation`, `chat_message(tools json)`, `chat_memory(owner_key)`.
- WS-L: `getEntitlements` for anonymous keys (chat falls back to a local Free default); who consumes the document slot (chat only checks `remaining`; `documents.draft` should call `consumeDocumentSlot`).
- WS-B: `requireActor()` is used when present (chat falls back to getSession/startAnonymousSession).
- WS-C: chat components import path; WS-J: support settings (hours, WhatsApp, email) -> `ChatConfig.support`.
- WS-0: add `evals/chat` ownership OK; consider adding chat events (`notice`, `error`) to contracts.

## Integration TODO (from WS-M, branch claude/documents-ea540f)
Adapt `tools.ts` startDocument/draftDocument when documents merges: pass userId first to buildContext/interview/draft/revise; questions are `{id,text}[]`; map AppError `entitlement_required` (use `.upgrade`), `budget_exhausted`, `ai_disabled` to tool results; for `aiAssistance: restricted` send the student to `documentStartHref(target, docType)` before starting. Chat never consumes slots.

## Update: integration phase (done)
- `configureChat(deps)` exported (registers `chat.main`/`chat.light`/`profile.extract`/`classify` handlers on the ai gateway, Prisma store when `deps.db` else in-memory `globalSingleton`); `getDataParticipant()` (claim/export/delete) for accounts.
- Prisma store (`store-prisma.ts`) over `Conversation`/`Message`; memory = latest conversation `summary` (no memory table, no schema ask needed).
- Neighbours reached only through structural ports (`ports.ts`); documents API is userId-first; stubs for tests/evals in `testkit.ts`.
- No AI provider/route configured -> "AI is not set up" notice + knowledge-base answer, no crash.
- Routes use `peekActor` (history page) / `requireActor` (handlers), name-based AppError check, `ChatEvent` from `@/contracts`.
- Tests: 28 passing, incl. end-to-end through the real ai gateway (`createTestGateway`, scripted provider): profile -> matches -> guide. Eval suite `evals/chat` passes (harness not merged here; run via WS-Q's).
- Not used: PGlite (Prisma delegate double instead). Never touched live DB or secrets.
- Known unrelated breakage in merged tree: billing/ai index exports, `src/server/container.ts`/`ports.ts` typecheck, lint on billing internals.
