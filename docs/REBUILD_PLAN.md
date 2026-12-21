# Uniplanr 2.0 — Total Rebuild Plan

Status: draft v1 · Owner: Chimaobi Dennis · Audience: the lead agent and every workstream agent

## 1. Product in one paragraph

Uniplanr is an admission-guidance platform for students applying to **master's programmes in Sweden**. A student opens a link, **chats with Uniplanr**, and the chat (1) learns their academic background, (2) matches them to programmes they are actually eligible for, and (3) generates a **step-by-step application plan** (admission, scholarships, visa/residence permit, pre-arrival) with deadlines, document checklists and links to the real university portals. Admins keep the programme catalogue accurate by **scraping and AI-extracting** programme pages and reviewing them before publishing.

Uniplanr **does not submit applications**. Students apply on the official portals; Uniplanr is the roadmap, checklist and coach. Every surface (UI copy, chat answers, emails) must respect that. This rule comes from the legacy product guide and is non-negotiable.

### North-star outcome (the end state)

> A student clicks the link, chats for ~5 minutes with no signup wall, sees the programmes they are eligible for with honest reasons, picks some, and walks away with a dated, personalised application plan they can follow and track, with correct guidance at every step.

## 2. What exists today (inputs to this rebuild)

| Asset | Where | Use |
|---|---|---|
| Legacy Laravel app (Livewire, Jetstream, MySQL) | `legacy/` (local only, not in this repo) and `files.zip` (a ~1 GB copy incl. `.git` and `.env`; never commit, never read `.env`) | Domain reference, data to migrate |
| Legacy product guide | `legacy/docs-old/UNIPLANR_APPLICATION_PROCESS_GUIDE.md` | Source of truth for guide structure, tone, do/don't phrases |
| Tiered matching + AI extraction notes | `legacy/docs-old/TIERED_MATCHING_SUMMARY.md`, `AI_EXTRACTION_GUIDE.md` | Existing matching tiers and 2-stage extraction design |
| Legacy-mirror Prisma schema (73 models) | `prisma/schema.prisma` | **ETL source mapping only** (see §5). Not the app schema |
| Next.js 16 + TS app (home, `/programs`, program detail on sample data) | `src/` | Design-system seed and route shells |
| ~850 Swedish master's programmes, 5 forum posts, real users | production MySQL | Data to import (needs a dump from the owner) |

Legacy features and their fate:

- **Keep and improve:** programme catalogue, matching, application guides and steps, documents (+AI writing), notifications/email, the Premium plan (human advisor), admin scraping/enrichment, chatbot (UniAI).
- **Rebuild as the centre of gravity:** chat becomes the primary interface, not a side widget.
- **Defer (post-launch):** forum, blog, promotion tasks/coupons, visitor analytics tables (use PostHog), multi-country catalogue.
- **Do not port:** the legacy `applications.application_login` / `application_password` fields. The new app stores a student's third-party portal login **only** in the opt-in, encrypted, revocable, auto-expiring vault of ADMIN_PLAN §3.3a (shared with their assigned advisor, never used by the product itself).

## 3. Architecture

**Stack:** Next.js 16 (App Router) · TypeScript strict · Tailwind · Prisma 7 + Postgres (Supabase) · Auth.js · Vercel AI SDK behind our own **AI gateway** (Anthropic and OpenRouter providers; models and task routing are admin-managed data, see §3.1) · Inngest (background jobs and cron) · Zod everywhere · Vitest + Playwright · Vercel.

**One deployable app, strict module boundaries.** Agents work in parallel only if they cannot step on each other, so the code is split into modules with a public API each:

```
src/
  contracts/            # Zod schemas + TS types shared by all modules (frozen at M0, change via RFC)
  modules/
    accounts/           # auth, sessions, anonymous→account claim, roles, GDPR export/delete
    catalog/            # universities, programmes, requirements, deadlines (read API + admin writes)
    ingestion/          # scrape → extract → validate → review queue → publish
    matching/           # eligibility engine (deterministic) + ranking/explanations (LLM)
    guides/             # step templates, guide generation, progress, deadlines
    chat/               # agent orchestrator, tools, memory, streaming, evals
    documents/          # uploads, versions, AI drafting (SOP/CV), sharing
    notifications/      # email (Brevo), in-app, reminders
    billing/            # Stripe, plans (Free/Pro/Premium), entitlements, credits, advisor
    knowledge/          # Sweden admissions knowledge base with sources + last_verified
    ai/                 # AI gateway: providers, models, task routing, fallbacks, usage metering
    admin/              # admin-only services (users, analytics, settings)
  app/                  # routes: composition only, no business logic
  components/           # shared UI (design system)
```

Rules, enforced by lint (`eslint-plugin-boundaries`) and CI:

1. A module imports another module **only through its `index.ts`**; never reach into internals.
2. Routes in `src/app` call module services; they hold no business logic.
3. Cross-module data shapes live in `src/contracts`. Changing one needs an RFC (see §8).
4. Every module ships **fixtures and an in-memory fake** of its public API, so other agents can build against it before the real implementation lands.
5. All external calls (LLM, scraping, email, SMS, Stripe) go through an adapter with a fake for tests.
6. **No module calls an LLM provider or names a model.** Modules call `ai.run(task, input)` with a *task key*; the gateway decides the model (see §3.1).

### 3.0b Steps are data

Tracks and steps (Admission, Scholarships, Visa, Pre-arrival, and any new one) are admin-managed templates built from content blocks with conditions, due-date rules, scope overrides, versioning and AI drafting, specified in **ADMIN_PLAN §3.6**. The legacy step form is the baseline for flexibility.

### 3.0a Legacy parity

A second file-by-file re-read of the legacy student and admin flows is recorded in **`docs/LEGACY_PARITY.md`**: every legacy behaviour the plan had missed, with the decision (add / defer / drop / ask) and the owning workstream. Briefs below reference its IDs (S1–S22, M1–M19). Notable additions: admission outcomes and accepting an offer (unlocks Visa/Pre-arrival), programme ranking and selection lock, visa appointment reminders, student↔advisor thread, human-support handoff, document-type catalogue, deadline time-zone rule, entitlement migration, contributor role with maker-checker.

### 3.0 Admin

The admin console is specified in **`docs/ADMIN_PLAN.md`**: programme **editions** (a programme keeps its identity while the code, deadlines and fees change every admission round) with a yearly roll-forward wizard and diff review, user/student management, advisor workspace, knowledge and step-template editors, plans/coupons/payments, email/SMS console, AI console, RBAC, audit log. Its targets are A1–A16 and count toward launch.

### 3.1 AI gateway: providers, models, tasks, fallbacks (admin-managed)

The owner uses **Anthropic directly and OpenRouter**, and wants admins to add models and assign them to tasks, with fallbacks, without a deploy. So models are **data**, not code.

**Concepts**

| Concept | What it is |
|---|---|
| **Provider** | `anthropic` (direct API) and `openrouter` (one key, many vendors). Built on AI SDK provider packages behind one `ProviderAdapter` interface so a third provider can be added later. API keys live in environment/secret storage; the database stores only the key *reference name* and status, never the key itself. |
| **Model** | A row per usable model: provider, provider model ID (string copied from the provider's docs/list, never hard-coded in app code), display name, capabilities (tool calling, structured output, vision, context window, max output), price per million input/output tokens (so cost is computed), status (`draft | active | disabled | deprecated`), last health check. OpenRouter's model list can be synced into a picker; Anthropic models are added by ID. |
| **Task** | A named job the product does, defined in code with its requirements (needs tools? needs structured output? needs vision? latency class). Initial tasks: `chat.main`, `chat.light` (routine Q&A), `profile.extract`, `ingest.extract`, `ingest.escalate`, `match.explain`, `scholarship.explain`, `doc.interview`, `doc.draft`, `doc.revise`, `doc.check`, `plan.personalize`, `transcript.parse`, `scholarship.extract` (PDF layouts the parser cannot read) and `scholarship.extract_requirements` (typed application requirements with quotes), `ingest.match` (ambiguous programme identity, discontinued detection), `ingest.summarize_diff` (diff summaries and anomaly flags), `notify.personalize`, `classify` (cheap routing/moderation), `embed` (if used). |
| **Route** | Admin-editable assignment: `task → primary model`, an **ordered list of fallback models**, parameters (temperature, max tokens, timeout), optional **per-plan override** (for example Premium `chat.main` uses a stronger model than Free), and optional **canary** (send X% to a candidate model). |
| **Usage record** | Every call logs task, model, provider, user/plan, tokens in/out, cost, latency, success/fallback used, error class. Powers budgets (T13) and the cost dashboard (E8). |

**Behaviour**
- **Fallback:** on provider error, rate limit (429), overload (5xx), timeout, or a model being disabled, the gateway tries the next model in the route. Streaming only falls back *before the first token*; after that it fails cleanly with a retry. A **circuit breaker** takes a failing model out of rotation for a cooldown and alerts admins. A fallback must satisfy the task's capability requirements (an admin cannot assign a model without tool-calling to `chat.main`; the UI blocks it).
- **Safe changes:** a new model starts as `draft`. Before it can be set as a primary, the admin runs the task's **test set** (small golden prompts from `evals/`) and sees pass/fail, cost and latency against the current model. Route changes are versioned with a one-click rollback and an audit entry.
- **Budgets:** `ai.run` checks the user's entitlements/budget (WS-L) before the call, records usage after, and applies per-call max tokens. Cheaper model tiers are the first lever for cost control; the admin sees projected cost per plan if a route changes.
- **Prompts:** system prompts and task instructions live as **versioned prompt templates** in the repo (reviewed in PRs), referenced by task key; admins tune routes and parameters, not free-form prompts, in v1. (Editable prompts with versioning can come later.)
- **Privacy:** only the minimum context goes to a model; provider zero-retention/no-training settings are configured per provider where available; OpenRouter routing is restricted to approved vendors/regions the owner selects; no student PII in logs or prompts beyond what the task needs.
- **Provider health page** in admin: status, error rate, p95 latency, spend today per provider.
- Initial model IDs are chosen at implementation time from each provider's current docs (the models page and OpenRouter's list), then recorded as seed data, not code.

### The key design decision: AI proposes, rules decide

Legacy matching was keyword scoring plus an LLM re-rank. For a product where a wrong "you're eligible" costs a student a real application, the rebuild splits responsibilities:

- **Eligibility is deterministic code** over structured requirements (degree level, field, GPA/grade scale conversion, language test and minimum score, prerequisite credits, deadlines, tuition vs budget). Output: `eligible | likely | unclear | not_eligible` plus the exact unmet or unverified criteria.
- **The LLM does language work:** extracting the student profile from chat, ranking among eligible programmes by fit, explaining results, and personalising the plan's wording. It never overrides an eligibility verdict.
- **Freshness and grounding:** facts about the Swedish process (portals, fees, rounds, residence permit rules) live in `knowledge/` with a source URL and `last_verified` date. The chat answers from that store and says "check the official page" when an entry is stale.

### The chat agent (tools)

The agent is a tool-calling loop with a strict system prompt (tone and phrase rules from the legacy guide). Tools, all defined in `contracts/chat-tools.ts`:

`updateProfile` · `getProfile` · `searchPrograms` · `matchPrograms` · `getProgram` · `comparePrograms` · `createGuide` · `getGuide` · `completeStep` · `explainStep` · `getDeadlines` · `searchKnowledge` · `findScholarships` (teaser or full by entitlement) · `requestHumanAdvisor` · `startDocument` / `draftDocument` (from programme context, metered by plan)

Every tool receives the caller's `Entitlements` (from `contracts/billing`) and returns an `upgrade` hint instead of data when a feature is not included. The model never decides access.

Tool results render as **rich UI inside the chat** (match cards, step cards, deadline timeline) next to a persistent side panel showing profile → matches → plan. No signup wall: an anonymous session starts immediately; the student creates an account when they want to save or when they pick a programme, and the session is **claimed** (nothing is lost).

## 4. Product flow (target UX)

1. **Link → `/start`.** Chat opens with a short greeting and one question. No form first.
2. **Conversational onboarding.** The agent collects: highest degree + field, grades (with scale), language test or plan, work experience, nationality, budget/funding need, interests and target intake. It writes the profile live into the side panel and asks only for what is missing.
3. **Matching.** Eligible programmes first, then "close" ones with what is missing (for example a language score). Each card shows tuition, deadlines, fit reasons and unverified items.
4. **Pick programmes** (up to the portal's limit) → **create plan.** Each pick has **Add to my application**: Uniplanr's redirect opens the universityadmissions.se add-to-basket link for that programme and round in the student's own browser (Uniplanr never touches their portal account); the student confirms and the step completes (ADMIN_PLAN §2.3).
5. **Plan (the Application Guide).** Ordered steps in four tracks: Admission, Scholarships, Visa/Residence permit, Pre-arrival. Each step has: why it matters, exact actions, link to the official page, required documents, due date computed from the programme's deadline, "mark done", and "ask Uniplanr about this step".
6. **Write documents from the programme (see §4.2).** The programme's required documents (for example SOP, CV) appear in the plan; the student taps "Write with Uniplanr" and the writing space opens with the programme's context already loaded.
7. **Stay on track.** Dashboard, reminders by email/in-app, document checklists, re-planning when a deadline or requirement changes.
8. **Pro (paid).** Scholarship matching and a scholarship track, plus a number of AI-written documents.
9. **Premium.** A human advisor works alongside the student: document review, strategy, notes written into the plan.

### 4.1 Plans and pricing model

AI costs real money per conversation and human advisors cost time, so the product is a **ladder** of three plans: the whole admission process is free and self-service; students pay for **funding help and AI document writing (Pro)** and again for **a human by their side (Premium)**.

| | **Free** | **Pro** (paid) | **Premium** (paid) |
|---|---|---|---|
| Chat with Uniplanr | Fair-use monthly AI budget | Larger budget, best model | Largest budget, priority |
| Profile + programme eligibility matching | Full (deterministic, near-zero cost) | Full | Full |
| **Admission plan:** every step, portal links, document checklist, deadlines, reminders | **Full, always free** | Full | Full |
| Visa/residence permit and pre-arrival tracks | Free (mostly curated content) *(owner to confirm)* | Free | Free |
| **Deadline and step reminders** | **Email + in-app** | **SMS + email + in-app** (monthly SMS cap, config) | SMS + email + in-app (higher cap) plus advisor nudges |
| Scholarship matching + scholarship track | Teaser only ("N scholarships may fit you", no details) | **Full** | Full |
| **AI document writing** (SOP, CV, motivation letters, scholarship essays) from programme context | Templates, examples and guidance free; **1 starter document** so they can feel the value *(owner to confirm)* | **A set number of documents per plan period (N, config)**, each with a revision allowance | Higher or fair-use-unlimited documents, plus human review |
| Human advisor (assigned; document review, strategy sessions, notes in the plan) | No | No | **Yes** |

Principles (apply to design, copy and code):

1. **Never gate the admission process.** A student with no money can still complete a correct application, using templates and the checklist.
2. **Charge where marginal cost is high:** scholarship matching, AI document writing, and human time.
3. **No surprise cutoffs.** Usage is visible (documents left, AI budget). When the AI budget runs out, chat degrades gracefully to knowledge-base and template answers, keeps the plan fully usable, and offers an upgrade at a natural moment. It never stops mid-answer and never hides the plan or a student's existing documents.
4. **Teasers are honest.** The scholarship count is real; details unlock on payment.
5. **We charge for Uniplanr services only.** Never described as a university application fee (legacy rule).
6. **Enforced on the server.** A single `getEntitlements(user)` answer is checked inside the chat tool layer and the services; the UI only reflects it.
7. **Pricing is data, not code.** Plans, prices, document counts, revision allowances and AI budgets live in Stripe products and a config table, changeable without a deploy. Support **monthly** and a **season pass** (one payment covering an application cycle), since students apply in a short window. Allow regional price tiers.
8. **Reminders are the same engine on every plan; only the channel differs.** Email and in-app are free for everyone (cheap). **SMS is a paid feature** because each message costs money, especially internationally. Reminder rules are computed once from the plan's deadlines; the plan decides which channels fire. If an SMS cannot be delivered, fall back to email. SMS is opt-in only, with a verified phone number, quiet hours by the student's time zone, and a per-month cap.
9. **Cost control by design, so the free tier is sustainable:** deterministic eligibility (no LLM), curated step templates, cached match explanations and knowledge lookups, small model for extraction/classification and routine Q&A, larger model only where quality matters, per-conversation and monthly per-user budgets, and a cost dashboard per plan.

### 4.2 Document writing from programme context

The flagship use of AI after matching. A student never starts from a blank page or pastes the programme in by hand: the programme **is** the prompt context.

**Targets of writing:** a document is written for a **programme edition** (SOP, CV, motivation letter) **or a scholarship edition** (scholarship essay, statement, CV in the funder's format, reference-request letter), using that target's own requirements and prompt; both appear as required documents in the student's plan.

**Unit of count:** one **document** = one deliverable for one programme *or scholarship* (for example "SOP for Programme X" or "Essay for Scholarship Y"). Adapting an existing SOP to another programme is a new document slot (cheaper in AI budget because it reuses the student's earlier answers). Each document has a revision allowance. Plans count documents; students never see tokens.

**Flow**
1. In the plan, each programme's **required documents** are listed (typed from the programme's requirements: type, required or optional, word or page limit, format, instructions, source link). Tapping **"Write with Uniplanr"** (or asking in the chat, "help me write my SOP for X") creates a `DocumentProject(programme, type)` and opens the writing space.
2. **Context pack** assembled automatically (see `contracts/document-context`; the target is a programme edition or a scholarship edition). For a scholarship it uses the scholarship's own essay prompt, word limit, selection criteria and funder mission, the programme the student is applying to, and the student's story bank. For a programme it uses: the programme (what it is about, structure, career outcomes, selection criteria, the university's own guidance on the document, limits and format), the student's profile (degree, grades, experience, goals), **why this programme matched** (fit reasons from the matching engine), the matched scholarship if relevant, curated knowledge entries on what Swedish universities look for in this document type, and the student's other documents for consistency (their CV when writing the SOP, and the reverse).
3. **Interview before drafting.** The agent asks 3–6 targeted questions to gather the student's real stories and reasons (motivation, relevant projects, why Sweden, why this programme, goals). It does not invent experience.
4. **Outline → draft → revise.** The student edits in a side-by-side editor with version history, "improve this paragraph", tone and length controls, and a **limit meter** (words/pages vs the programme's rule). Unknowns appear as visible placeholders (for example "[add your thesis result]"), never as made-up facts.
5. **Check:** programme facts cited in the draft (course names, focus areas) are verified against the catalogue; a checklist compares the draft to the programme's selection criteria and limits.
6. **Finish:** export as PDF/DOCX, mark the checklist item "ready". The student **uploads it to the university portal themselves**; Uniplanr does not submit.

**Integrity rules:** drafts are the student's starting point and must be edited by them; the UI says so. Where a university's guidance restricts AI assistance for a document, the programme's record carries that rule and the writing space shows it before the student starts. No fabricated achievements, grades or references; no content copied from other students' documents; documents are private to the student unless explicitly shared with their advisor.

## 5. Data strategy

- **App schema v2 (new, clean):** about 25 core tables, designed in WS-A: `user`, `student_profile`, `university`, `program` (stable identity), `program_edition` (per admission round: code, year, intake, status, deadlines, fees; see ADMIN_PLAN §2), `program_code_history`, `program_requirement`, `program_source` (provenance and hash for change detection), `match_result`, `guide`, `guide_step`, `step_template`, `knowledge_entry`, `document`, `document_version`, `conversation`, `message`, `notification`, `subscription`, `advisor_assignment`, `ingestion_job`, `ingestion_review_item`, `audit_log`, `role`/`permission`/`user_role`, `ai_provider`/`ai_model`/`ai_route`/`ai_usage`, `coupon`, `email_template`, `email_rule`, …
- **The current 73-model `prisma/schema.prisma` is a legacy mirror** used only to read the old MySQL dump. WS-A writes an **ETL** (legacy → v2) with row-count and checksum reports. It is idempotent and rehearsed on staging.
- Legacy columns were partly inferred (migrations have gaps, for example `documents` is never created). **Blocker for ETL:** a schema-only `mysqldump --no-data` from production.
- Programme requirements move from free-text/JSON blobs to a **typed requirements model** (the heart of the eligibility engine).

## 6. Targets (definition of "done")

Each target is measurable and owned. The project ships when all **P0** targets are green.

### Product targets

| ID | Target | Priority |
|---|---|---|
| T1 | From the link, a new student completes onboarding in the chat in **≤ 12 turns / ≤ 6 minutes** and sees matches | P0 |
| T2 | Eligibility engine: on the 60-profile golden set, **0 false "eligible"** on hard constraints (degree level, language minimum, missing mandatory prerequisite) and ≥ 90% agreement with expert labels overall | P0 |
| T3 | Plan generation produces a dated, track-complete plan for any published programme; every step has an action, a source link and a due date | P0 |
| T4 | Chat answers about the Swedish process are grounded: ≥ 95% of eval answers cite a knowledge entry; stale or missing facts trigger "verify on the official page" | P0 |
| T5 | Admin can ingest a university's programme list, review AI-extracted fields side by side with the source, and publish; extraction field accuracy ≥ 95% on the labelled sample | P0 |
| T6 | Account claim: anonymous work survives signup and login on another device | P0 |
| T7 | Reminders: deadline and stalled-step notifications by email and in-app, respecting preferences | P1 |
| T8 | Documents: upload, version, share with an advisor, export; checklist per programme tied to the plan (AI writing itself is T14) | P1 |
| T9 | Premium: Stripe checkout, advisor assignment, advisor notes shown in the plan | P1 |
| T10 | Legacy data migrated: users (password hashes still valid), programmes, universities, applications → guides | P1 |
| T11 | Plan ladder works: Free gets the complete admission plan and deadlines with no payment; Pro unlocks scholarship matching and a set number of AI documents; Premium adds a human advisor; entitlements enforced server-side and verified by tests for every gated tool and route | P0 |
| T12 | Scholarship matching: every scholarship has typed eligibility rules, a source link and a deadline; on the golden set, 0 false "eligible" on hard constraints (nationality, level, programme list, deadline) | P0 |
| T13 | Budget behaviour: when a user's AI budget is exhausted, chat degrades gracefully (no mid-answer cutoff, plan stays usable, upgrade offered once, not nagging) | P0 |
| T16 | Portal hand-off: from any open programme edition the student reaches the correct universityadmissions.se add-to-basket page (right code and period) in ≤ 2 clicks; broken or closed links never shown; click tracking works; batch checklist for several programmes; the owner-run spike confirms real portal behaviour | P0 |
| T17 | Scholarship data: SI yearly PDF ingested into programme links with full match/queue accounting; university/external scholarships extracted from programme pages, deduplicated and reviewed; every link has a source | P0 |
| T18 | Scholarship applications: for the launch scholarships, each has a generated application sub-plan (apply link, one step per document/essay/reference, due dates from its own deadline and dependencies), and the student can write each essay/document with Uniplanr from the scholarship's own prompt and limits; limits/entitlements apply as for programme documents | P0 |
| T19 | Legacy parity: every row in `LEGACY_PARITY.md` is marked built, deferred or dropped with evidence; ETL maps all legacy enums; paid/unexpired entitlements honoured after migration; no credential or key migrated | P0 |
| T20 | Steps are data: Admission, Scholarship, Visa and Pre-arrival tracks, and any new track, are created and changed by admins (manually or with AI drafts) with conditions, due-date and completion rules and scope overrides, previewed and published without a deploy; no step text, deadline rule or track exists only in code | P0 |
| T21 | Payments: Stripe, Paystack, Flutterwave and Remita selectable per admin configuration (write-only encrypted keys, test/live mode, routing by country/currency), one order model, signature-verified idempotent webhooks, reconciliation | P0 |
| T14 | Document writing from programme context: a student can open any required document from the plan, answer a short interview, and get a first draft in ≤ 5 minutes. Evals: **0 hallucinated programme facts** (every course/focus cited exists in the catalogue), **100% word/page-limit compliance**, **0 invented personal facts** (only student-provided facts or placeholders), limits per plan enforced | P0 |
| T15 | Reminders: every deadline and stalled-step reminder reaches the student on the channels their plan includes (Free: email + in-app; Pro/Premium: plus SMS) within 15 minutes of its scheduled time; no duplicate sends; SMS only to verified, opted-in numbers; STOP/opt-out honoured immediately; a changed deadline updates pending reminders | P0 |

### Engineering targets

| ID | Target |
|---|---|
| E1 | `tsc`, lint, unit tests and build green on every PR; boundary lint passes |
| E2 | Playwright e2e for the three journeys: student chat→plan, admin ingest→publish, premium checkout |
| E3 | Chat first token **p95 < 2 s**; pages LCP < 2.5 s on mid-range mobile; Lighthouse accessibility ≥ 95 |
| E4 | Chat eval suite (`chat/evals`) runs in CI nightly: grounding, tone rules ("we never submit for you"), refusal of out-of-scope requests, no PII leakage |
| E5 | Security: Zod validation on every route/tool input, authorization derived from session (never from IDs in URLs), rate limits on chat and auth, secrets only via env |
| E6 | Privacy (GDPR): consent record, data export and delete, EU region for DB, vendor list, retention policy, no student passwords for third-party portals stored |
| E7 | Observability: Sentry, structured logs without PII, LLM cost and latency per conversation, admin cost dashboard |
| E8 | Cost guardrails and unit economics: per-conversation and monthly per-user token budgets, caching, model tiering; dashboard of AI cost per plan and per active user; the **free-tier AI cost per activated student** and the **gross margin per paid plan** have owner-set limits (set after a pilot) with alerts when breached |
| E9 | AI gateway: no module imports a provider SDK or a model ID (lint rule); every LLM call goes through `ai.run(taskKey)`; fallback and circuit-breaker tests with a fake provider; a model disabled in admin stops being used within 60 s; route changes are audited and reversible | 
| E10 | Admin security: every admin route/action behind `can()`; audit log complete; admin 2FA; see ADMIN_PLAN §4 and targets A1–A10 | 

## 7. Work breakdown (workstreams)

Detailed briefs live in `docs/workstreams/`. Each brief states what the agent **owns**, what it **consumes and provides**, deliverables, and acceptance targets.

| WS | Name | Owns | Wave |
|---|---|---|---|
| WS-0 | Lead / integrator | `src/contracts`, CI, lint rules, RFCs, merges | 0, ongoing |
| WS-A | Data, schema v2 and ETL | `prisma/`, `src/modules/*/repo`, ETL scripts | 1 |
| WS-B | Accounts, auth and privacy | `src/modules/accounts` | 1 |
| WS-C | Design system and app shell | `src/components`, `src/app/(marketing)` | 1 |
| WS-D | Ingestion pipeline | `src/modules/ingestion` | 1 |
| WS-E | Matching and eligibility | `src/modules/matching` | 1 |
| WS-F | Knowledge base and guide templates | `src/modules/knowledge`, `src/modules/guides` | 1 |
| WS-G | Chat agent | `src/modules/chat`, `src/app/(chat)` | 1–2 |
| WS-H | Public catalogue pages | `src/app/(catalog)` | 2 |
| WS-I | Student workspace | `src/app/(student)` | 2 |
| WS-J | Admin console (see `ADMIN_PLAN.md`) | `src/app/(admin)`, `src/modules/admin` | 1 (shell, RBAC, audit) → 2 |
| WS-K | Notifications and reminders | `src/modules/notifications` | 2 |
| WS-L | Billing, plans, entitlements and advisor | `src/modules/billing` | 1 (entitlements) → 2 |
| WS-M | Documents and AI drafting | `src/modules/documents` | 2 |
| WS-N | AI gateway (providers, models, task routing, fallbacks) | `src/modules/ai` | 0–1 |
| WS-Q | QA, evals, security, performance | `tests/`, `evals/` | 1→3 |

### Waves and dependency order

```
Wave 0  WS-0: contracts v1, schema v2 skeleton, fixtures/fakes, lint boundaries, CI, Supabase + Inngest + Sentry wired
           │   (everything below starts only after M0 is tagged)
Wave 1  A, B, C, D, E, F, G(agent core on fakes), N(AI gateway), L(entitlements), Q(eval harness)   ← all parallel
           │   M1: each module's real implementation passes its own tests; fakes still exported
Wave 2  H, I, J, K, L, M, G(rich UI + memory)                        ← all parallel, on real modules
           │   M2: end-to-end journey works on staging with real data
Wave 3  Integration, hardening, ETL cutover rehearsal, security/GDPR review, load + cost tests, soft launch
           │   M3: all P0 targets green → launch
```

### Milestones

- **M0 – Foundations (≈3–5 days):** contracts v1 merged; boundary lint; fixtures and in-memory fakes for every module API; schema v2 skeleton; staging Supabase and env validation; CI gates; agent brief template. *Gate:* `npm run check` passes on an empty-but-wired app and every module has a stub `index.ts`.
- **M1 – Modules real (≈2–3 weeks):** each WS-A–G implementation done behind its public API with unit tests and eval/golden sets.
- **M2 – Journey end-to-end (≈2–3 weeks):** chat → profile → matches → plan → tracking works on staging with imported real programmes; admin ingest → review → publish works.
- **M3 – Launch readiness (≈2 weeks):** T1–T6 and E1–E8 green; legacy data migrated; redirects from old URLs; soft launch to a cohort; rollback plan.

Timeline assumes several agents in parallel plus the owner reviewing PRs; the owner's review bandwidth is the real constraint, so PRs stay small (target < 400 changed lines, one concern each).

## 8. Multi-agent operating protocol

1. **One brief per agent.** Start each agent with `docs/workstreams/WS-x.md` plus this file. The brief lists owned paths; an agent edits **only** its owned paths. Anything else is requested from the owner of that path.
2. **Worktree per agent.** Each agent runs in its own git worktree and branch `ws-x/<topic>`. Merge to `main` only through PRs, using merge commits or rebase-merge (no squash), so each agent's real incremental commits stay in the history.
3. **Contracts first, RFC to change.** To change `src/contracts/*`, open a PR titled `RFC: …` with the reason and affected workstreams, tagged to the lead. Breaking changes need a migration note. Additive changes can merge with lead approval.
4. **Build against fakes.** Never block on another workstream: import the other module's `index.ts`; in dev/test the fake implementation is selected by `MODULE_<NAME>=fake`. Switch to real when that module's M1 lands.
5. **Definition of done for a PR:** typecheck, lint (incl. boundaries), unit tests, relevant evals, docs updated, no secrets, no real personal data in fixtures, screenshots for UI.
6. **Status file.** Each agent keeps `docs/workstreams/status/WS-x.md` (done / next / blocked / asks). The lead reads these, not chat logs.
7. **Conflict rules.** Shared files (`package.json`, `prisma/schema.prisma` for v2, `src/contracts`) are changed only by the lead or via RFC. Schema changes go through WS-A with a migration.
8. **Security and data hygiene.** No `.env*`, no production dumps, no real student data in the repo or in prompts to third-party tools. Test data is synthetic.
9. **Escalate, don't guess.** Domain doubts about Swedish admissions go to the `knowledge` entries with sources; if no source exists, mark `unverified` and ask the owner.

## 9. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Wrong eligibility or process advice harms a student | Deterministic eligibility; grounded answers; `last_verified` dates; "verify on official page" UX; golden-set and eval gates |
| Scraping breaks or violates site terms | Respect robots/terms; rate limits; source hash change detection; human review queue; adapters per university |
| Agents collide or diverge | Strict module boundaries, owned paths, contracts and RFCs, fakes, small PRs |
| LLM cost/latency growth | Token budgets, caching, model tiering, cost dashboard, async jobs for heavy work |
| Legacy data quality (inferred schema, orphan rows) | Schema-only dump first, ETL with reports, rehearsals on staging, no cutover until counts match |
| GDPR exposure (documents, passports, nationality) | Minimise stored data, EU region, consent, export/delete, encryption of documents at rest, access logs |
| Free tier AI cost outgrows revenue | Budgets, graceful degradation, deterministic core, curated templates, cost dashboard with alerts, pilot before choosing limits |
| Paywall feels unfair or hurts trust | Admission plan always free, honest teasers, transparent usage, season pass and regional pricing |
| SMS cost or deliverability problems (international rates, sender registration rules) | Paid-only, monthly caps, per-country cost table and provider routing, email fallback, delivery log and cost dashboard, launch SMS to a few countries first |
| Owner review bottleneck | Small PRs, status files, automated gates, weekly integration batch |

## 10. Open decisions for the owner

1. **Auth providers:** email+password and Google only, or also magic link? (Recommended: add magic link for students.)
2. **LLM providers and models:** decided: **Anthropic + OpenRouter**, admin-managed models, task routes and fallbacks (§3.1). Still needed from you: monthly AI budget ceiling, which OpenRouter vendors/regions are allowed (privacy), and the initial model per task (I will propose a table, you approve).
3. **Pricing:** prices for Pro and Premium; how many documents Pro includes per period and how many revisions each (and whether Premium is unlimited or has a fair-use cap); whether Free includes one starter document; monthly vs season pass (recommended: offer both); regional price tiers; whether visa/pre-arrival stays free (recommended: yes); size of the free AI allowance (decide after a cost pilot); is Premium a package of N sessions or time-boxed per cycle; refund policy; Remita still needed alongside Stripe?
3c. **SMS:** which provider (for example Twilio, Vonage or a regional one), which countries students come from first (delivery and sender-ID registration rules differ by country), the monthly SMS cap for Pro vs Premium, and whether WhatsApp reminders come later.
3e. **In-flight legacy Premium cases (decided):** migrate to Premium with progress kept; legacy stored portal logins for in-flight cases are imported **encrypted into the sharing vault**, students are notified and can review/revoke at once, and everything else is purged. New sharing is opt-in (ADMIN_PLAN §3.3a).
3f. **Payments (decided):** Stripe, Paystack, Flutterwave and Remita all supported; the admin enables the approved ones and adds keys in the console (ADMIN_PLAN §3.7). Still needed: which are already approved for you, and the launch currencies.
3g. **Legacy credits (decided):** existing credits are **ignored in the migration**; the owner compensates students after the upgrade using the admin grant tool (plan time or document slots). Unexpired, unused coupons may carry over; to confirm with counts.
3h. **Supabase:** a project already exists (the owner holds its reference). Confirm its **region** (EU recommended for GDPR) and whether it is staging or production; connection strings go in `.env.local`/Vercel only, never in the repository.
3d. **Portal spike (needs you):** confirm with a real universityadmissions.se account what the add-to-basket link does when logged in and when logged out; check the portal's terms/robots for automated listing access and decide if we ask them for permission or a feed; confirm how period ids (30, 31) map to codes (HT_2027).
3b. **Scholarship coverage for launch:** which sources first (for example the Swedish Institute scholarships, university scholarships, external funders)? Scholarship data needs a source and an owner like programmes do.
4. **Programme scope for launch:** Swedish master's only (recommended) or add other levels/countries later.
5. **Production access:** schema-only dump, a data export, and the legacy `.env` rotation status.
6. **Brand/voice:** keep the yellow/black identity and the "lifetool" tagline? Provide any brand assets.

## 11. Immediate next steps

1. Owner approves this plan and answers §10.
2. Lead agent executes **M0** (see `docs/workstreams/WS-0-lead.md`).
3. Spawn Wave 1 agents with their briefs once M0 is tagged.
