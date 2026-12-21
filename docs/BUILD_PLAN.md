# Build plan: first wave (10 agents)

How the rebuild starts. Read `REBUILD_PLAN.md` for the product and targets, your own `workstreams/WS-x.md`, and this file. Wave 1a is **ten agents on ten disjoint path sets**, so nothing collides.

## Why these ten, and what waits
These workstreams need nothing from each other to start. They either produce pure logic (matching, guides, ingestion parsing, reminders, billing rules, AI routing) with their own types and fakes, or own files nobody else touches (design system, schema, test harness, foundations).

**Waits for wave 1b (needs the above):** WS-B accounts/auth (needs schema + contracts), WS-G chat (needs ai, matching, guides, knowledge), WS-H catalogue pages, WS-I student workspace, WS-J admin console, WS-M documents/writing (needs ai, billing, catalogue). Do not start them yet.

## Assignments

| # | Agent | Branch | Owns (only edit these) |
|---|---|---|---|
| 1 | **WS-0 Foundations** | `ws-0/foundations` | `src/contracts/**`, `src/modules/*/index.ts` + fakes + fixtures (skeleton for all modules), `eslint.config.*`, `.github/workflows/ci.yml`, `CODEOWNERS`, `docs/rfc/**`, `package.json` scripts, `src/env.ts` |
| 2 | **WS-C Design system** | `ws-c/design-system` | `src/components/**`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/design/**` (dev kitchen-sink page) |
| 3 | **WS-A Schema v2** | `ws-a/schema-v2` | `prisma/**`, `prisma.config.ts`, `scripts/etl/**` |
| 4 | **WS-N AI gateway** | `ws-n/ai-gateway` | `src/modules/ai/**`, `evals/ai/**` |
| 5 | **WS-Q Test harness** | `ws-q/test-harness` | `tests/**`, `playwright.config.ts`, `evals/_harness/**`, `.github/workflows/evals.yml` |
| 6 | **WS-E Matching** | `ws-e/matching` | `src/modules/matching/**`, `evals/matching/**` |
| 7 | **WS-F Guides + knowledge** | `ws-f/guides-knowledge` | `src/modules/guides/**`, `src/modules/knowledge/**`, `content/**`, `evals/guides/**` |
| 8 | **WS-D Ingestion** | `ws-d/ingestion` | `src/modules/ingestion/**`, `evals/ingestion/**` |
| 9 | **WS-K Notifications** | `ws-k/notifications` | `src/modules/notifications/**` |
| 10 | **WS-L Billing + crypto** | `ws-l/billing` | `src/modules/billing/**`, `src/lib/crypto/**` |

## Common rules (every agent)
1. Work in your own git worktree on your branch; commit small, real commits. **Do not push and do not open PRs**; the integrator merges.
2. Read `AGENTS.md` first: this Next.js version differs from what you know; read the relevant guide in `node_modules/next/dist/docs/` (run `npm install` in your worktree) before writing any Next code.
3. Edit only your owned paths. If you need a change elsewhere, write it under **Asks** in `docs/workstreams/status/WS-x.md` (create it; keep under 30 lines: Done / Next / Blocked / Asks).
4. **Types:** `src/contracts` lands in parallel. Until it does, define the types you need in `src/modules/<name>/types.ts` with Zod schemas at boundaries and a `// TODO(contracts)` marker; the lead reconciles by RFC. Keep names close to the plan (REBUILD_PLAN, ADMIN_PLAN).
5. **Safety:** never read or commit `.env*`, `files.zip`, keys or secrets; synthetic fixtures only (no real personal data); no real network or LLM/payment/SMS calls (use fakes and recorded fixtures); the legacy app is at `/Users/igsoftwebstudio/Documents/IGSOFT Web/uniplanr/legacy` (read-only reference, never read its `.env`).
6. **Dependencies:** add only what you need; check the package's current docs/npm before coding against it; note additions in your status file. If lockfile conflicts appear at merge, regenerate with `npm install`.
7. **Definition of done:** `npm run typecheck`, `npm run lint` and `npm test` pass in your worktree; your code has unit tests; modules expose a public `index.ts` and an in-memory/fake implementation; no module imports another module's internals (only its `index.ts`).
8. Final message: what is done, what is not, the commands you ran with results, and your asks.

## Wave 1b agents (started once contracts v1 existed)

They build against the **fakes and contracts** of wave 1a (merge `ws-0/foundations`, and read peers' branches with `git show`), then swap to real modules at integration. Same common rules and communication protocol.

| Agent (title prefix) | Branch | Owns |
|---|---|---|
| **WS-B** accounts | `ws-b/accounts` | `src/modules/accounts/**`, `src/app/(auth)/**`, `src/proxy.ts` (or the current Next convention) |
| **WS-G** chat | `ws-g/chat` | `src/modules/chat/**`, `src/app/(chat)/**`, `src/app/api/chat/**`, `evals/chat/**` |
| **WS-H** catalogue pages | `ws-h/catalogue` | `src/app/(catalog)/**` (programmes, universities, study destinations, sitemap, redirects map) |
| **WS-I** student workspace | `ws-i/student` | `src/app/(student)/**` **except** `documents/**` (owned by WS-M), `src/app/go/**` (portal hand-off redirect) |
| **WS-J1** admin core | `ws-j1/admin-core` | `src/modules/admin/**` (RBAC `can()`, audit writer), `src/app/(admin)/layout.tsx`, `(admin)/dashboard|users|advisors|plans|payments|email|ai|system/**` |
| **WS-J2** admin catalogue and content | `ws-j2/admin-catalogue` | `src/app/(admin)/catalog|ingestion|scholarships|steps|knowledge|universities|content/**` |
| **WS-M** documents and writing | `ws-m/documents` | `src/modules/documents/**`, `src/app/(student)/documents/**`, `evals/documents/**` |

Dependencies to talk about: WS-G ↔ WS-N/E/F/L/M (tools); WS-H, WS-I ↔ WS-C components and WS-E/F/L data; WS-J1 ↔ WS-B (roles, 2FA), WS-N (AI console), WS-L (plans, provider settings), WS-K (email console); WS-J2 ↔ WS-D (review queue), WS-F (step builder), WS-E, WS-A; WS-M ↔ WS-N (doc tasks), WS-L (document slots), WS-D (document requirements), WS-F (document steps).

## Communication protocol (agents talk to each other)

**One goal:** a student opens the link, chats with Uniplanr, and gets a correct, dated, personal plan (REBUILD_PLAN north star, T1–T21). Every agent builds one part of that chain and must make its part fit the neighbours'.

**Roster.** Sessions are listed by title; find peers with `ListAgents` by the title prefix and address them with `SendMessage` using the name exactly as the listing shows it (append its ` [ref]` only if asked): `WS-0` (lead and contracts owner) · `WS-C` design · `WS-A` schema · `WS-N` AI gateway · `WS-Q` test harness · `WS-E` matching · `WS-F` guides and knowledge · `WS-D` ingestion · `WS-K` notifications · `WS-L` billing · `WS-B` accounts · `WS-G` chat · `WS-H` catalogue pages · `WS-I` student workspace · `WS-J1` admin core · `WS-J2` admin catalogue/content · `WS-M` documents · the main session titled "Uniplanr TypeScript migration plan (fork)" (integrator and arbiter). Peers may start a few minutes apart; if one is not listed yet, message again later.

**Message format** (short, at most 8 lines, no file dumps; say where to look instead):
`[ANNOUNCE]` I published or changed a public interface: module, file, branch, commit, what changed, who is affected ·
`[NEED]` I need X from you (type/function/behaviour), why, by when ·
`[ANSWER]` reply to a NEED ·
`[CONFLICT]` two agents want the same file or concept; goes to ws-0 and main ·
`[BLOCKED]` I cannot continue until Y ·
`[DONE]` I finished a milestone (branch + commit + status file).
Check for incoming messages when you finish each deliverable and before any change to a shared interface; reply promptly (a one-line ANSWER is fine).

**Sharing code without pushing.** All worktrees share one local git repository, so you can read a peer's work without them pushing: `git show <branch>:<path>`, `git diff main..<branch> -- <path>`, or `git merge <branch>` into your own branch to pick up their commits (for example `git merge ws-0/foundations` to get `src/contracts`). Never edit files outside your owned paths, even after merging them in; if a merged file needs a change, send a NEED to its owner.

**Contracts hub.** `ws-0-foundations` owns `src/contracts/**` and will commit v1 early and ANNOUNCE it to everyone. Until you merge it, keep local types in `src/modules/<name>/types.ts` with `// TODO(contracts)`. When you need a shared shape added or changed, send ws-0 a NEED with the Zod snippet; ws-0 replies ADOPTED/CHANGED and announces. Do not invent a second definition of a shared concept. Naming follows REBUILD_PLAN/ADMIN_PLAN; if two agents coined different names, ws-0 decides.

**Who must talk to whom (known dependencies).**
| Provider → consumer | What | 
|---|---|
| ws-0 → everyone | contracts, module skeleton and fakes, lint rules |
| ws-a ↔ ws-0 | tables follow contracts; ws-a asks ws-0 for missing fields and announces table names others' repositories will need |
| ws-n → ws-d, ws-e, ws-f, ws-k, later chat/documents | `ai.run(taskKey, input)` signature and the task keys each uses; they send ws-n a NEED for each new task with its input/output schema |
| ws-l → ws-n, ws-k, ws-f, ws-e, later chat/documents | `getEntitlements`, `checkBudget`, `recordUsage`, `consumeDocumentSlot`; ws-n calls budget; ws-k reads `channels`; ws-f reads plan gating; ws-e reads scholarship teaser vs full |
| ws-q → ws-n, ws-e, ws-f, ws-d | `evals/_harness` API (dataset format, scorer interface, runner CLI); ws-q announces it first so others write datasets in the right shape |
| ws-f → ws-c, ws-k, ws-0 | StepTemplate block schema (ws-c renders it; ws-0 holds it in contracts), computed deadlines/event reminders for ws-k |
| ws-d → ws-a, ws-e, ws-f, ws-n | edition/scholarship shapes it produces (ws-a tables), matching keys for ws-e, programme-scope step overrides for ws-f, AI task keys for ws-n |
| ws-e → ws-f, ws-d | verdict/criterion shapes used when building plans; scholarship link semantics shared with ws-d |
| ws-c ↔ ws-f/ws-0 | block prop types must equal the contract; ws-c asks ws-0 for the final shapes and aligns |

**Overlap rule.** Owned paths are exclusive. If you find overlap or duplicated work, stop and send `[CONFLICT]` to ws-0 and main. Shared root files (`package.json`, lockfile, CI): add only what you need in a separate small commit; ws-0 resolves at merge.

**Sync points.** After your first public interface exists, then at about half-way, and at the end: post one `[DONE]` or progress line to ws-0 and the main session, and update your status file. Your final message lists every `[ANNOUNCE]` you made, every unanswered NEED, and what you assumed about neighbours.

## Integration
- The integrator (WS-0 lead, helped by the main session) merges branches in this order: 1 (contracts, lint, CI) → 3 (schema) → 2, 4, 5, 10 → 6, 7, 8, 9, resolving `package.json`/lockfile conflicts and aligning local types to `src/contracts`.
- Then **M0 is tagged**: `npm run check` green on `main`, every module has a stub and a fake, CI gates on.
- Wave 1b starts from the merged `main`.

## Per-agent assignments (summary; details in each brief)
1. **WS-0:** `src/contracts` v1 (profile, program/edition, eligibility, match, guide with the step-block union, knowledge, scholarship, document-context, notification, billing/entitlements, ai tasks, errors) as Zod + inferred types; skeleton + fake + fixtures for every module in `src/modules/*`; `eslint-plugin-boundaries` rules (plus a rule forbidding provider SDKs and hard-coded model IDs outside `src/modules/ai`); `npm run check`; CI; CODEOWNERS; RFC template. Publish contracts in the **first commits** so others can read them.
2. **WS-C:** primitives, shells (marketing, chat, student, admin as components), chat components, data components, tokens, a11y, kitchen-sink page; refine existing home page components; cookie-consent banner component.
3. **WS-A:** schema v2 (editions, scholarships, step templates/blocks, payments/provider config, portal_access vault, audit, RBAC, AI registry, etc.); legacy mirror moved to a separate legacy schema; seed; ETL skeleton + enum mapping; use `prisma migrate diff` to produce SQL (no live database needed).
4. **WS-N:** gateway with AI SDK providers (Anthropic, OpenRouter), model/route registry behind a repository interface (in-memory first), fallback + circuit breaker, metering, task catalogue, fake provider, tests.
5. **WS-Q:** Playwright config and smoke tests, eval harness (datasets, scorers, runner CLI, JSON/markdown report, cost cap), nightly workflow.
6. **WS-E:** deterministic eligibility engine, equivalence tables (versioned data), scholarship matching, 60 synthetic golden profiles, regression runner.
7. **WS-F:** step-template resolver (scope, conditions, due-date and completion rules, dependencies, impact preview), seed templates as data files, knowledge store + search (in-memory), deadline computation with time zones.
8. **WS-D:** portal listing parser (legacy fixtures), SI PDF table parser, programme/edition matching and roll-forward diff logic, anomaly flags, ingestion pipeline orchestration with fakes.
9. **WS-K:** reminder rule engine with the legacy cadences, channel selection by entitlements, quiet hours/time zones, idempotency, adapters (Brevo, SMS) behind interfaces with fakes, template rendering, inbox model.
10. **WS-L:** entitlements and plan config, document-slot and AI-budget accounting, `PaymentProvider` interface and Stripe/Paystack/Flutterwave/Remita adapters against fakes and recorded fixtures, webhook verification, encrypted credential store and the portal-access vault crypto in `src/lib/crypto`.
