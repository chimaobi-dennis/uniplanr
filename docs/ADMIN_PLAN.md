# Admin console plan

Companion to `REBUILD_PLAN.md`. Built by WS-J on services from the other modules. Based on a scan of the legacy admin (React pages under `legacy/resources/js/react-dashboard/src/pages/admin/*`, API in `legacy/app/Http/Controllers/Api/ApplicationController.php` and `AdminEmailController.php`, scraping in `DataManagementController.php`).

## 1. What the legacy admin does today (keep, fix, or drop)

| Area | Legacy | Verdict |
|---|---|---|
| Dashboard | Counts of students/programmes/payments, 31-day sparkline, recent activity; growth figure hardcoded | **Rebuild** with real metrics (§3.1) |
| Users/students | Search, filter by role/status, edit almost every field incl. subscription, credits, student profile; no bulk ops, no export, no impersonation, no delete | **Rebuild** (§3.2) |
| Applications / case officers | Assign officer, officer edits applications, marks programme submitted/fees paid/admitted, chat with student, "create account for student" with emailed plaintext password | **Rebuild as advisor workspace** (§3.3); drop the plaintext password |
| Programmes | Big CRUD modal with ~70 fields; unlabelled `status`; no year/intake concept | **Rebuild with editions** (§2) |
| Universities, file manager | Livewire pages only; React sidebar links are dead | **Rebuild** (§3.4) |
| Study destinations, steps | Per-country application portal, application/visa/scholarship steps, max programmes, application period | **Merge into knowledge base + step templates** (WS-F), edited from admin (§3.6) |
| Plans, fees, coupons, global settings | Subscription plans (JSON features), fee breakdown, AI-access toggle, promo tasks and coupons | **Replace with** plan/entitlement config (WS-L) and coupons (§3.7) |
| Email | Queue, templates, mailing lists, triggers, logs, Brevo settings | **Keep the idea**, rebuild on Inngest + Brevo (§3.8) |
| Scraping / AI extraction | Paste HTML or JSON of search results, DOM parse, AI enrich per programme, upsert by code | **Replace with ingestion pipeline + review queue** (§2.3, WS-D) |
| Blog, forum, messages | Blog CRUD without checks; no forum moderation; messages page is a stub | **Blog yes** (SEO), forum/moderation decide later (§3.9) |
| Chatbot knowledge base | Table exists, seeded by an unauthenticated endpoint, no editor | **Rebuild as the knowledge base editor** (§3.5) |
| Analytics | Visit/event tracking tables, public dashboard endpoint | **Use product analytics + our own funnel metrics** (§3.1) |
| AI settings | None beyond a `model` request parameter that any client could set | **New: AI gateway console** (§3.10) |
| Roles | `isAdmin` boolean and `role` string that can disagree | **New RBAC** (§4) |
| Security | Admin API had no auth middleware; admin id passed in the URL; mail/blog/promo/settings endpoints unchecked; no audit log | **Never repeated** (§4) |

## 2. Programmes: the yearly-change problem

**The legacy gap:** programmes are identified by `course_code`, and the code changes every admission round. Saving upserts by code and overwrites in place, so a new year either creates a look-alike duplicate or silently overwrites last year's deadlines. There is no year/intake field, no archive, no diff, no bulk close.

**The model: a programme has stable identity; each admission round is an edition.**

```
university 1──* programme (stable: slug, name, level, field, language, university)
programme 1──* edition (one per admission round / intake)
   edition: program_code (changes yearly), academic_year, intake_term, status,
            deadlines (by round), tuition and fees, requirements (typed), documents,
            portal links, source URLs + content hashes, verified_at, verified_by
edition status: expected → open → closed → archived      (public lifecycle, mostly automatic)
edition review: draft → in_review → published             (admin lifecycle)
```

- **Codes:** each edition stores its own `program_code`; `program_code_history` keeps old ones so a student's old link or an old code lookup still resolves.
- **Student data points at an edition**, not at the bare programme, so a student's plan keeps the deadlines they were given; if the edition's deadline later changes, the guide re-plans and notifies (WS-F, WS-K).
- **Public URLs are stable** (`/programs/<slug>`) and always show the current edition; older editions are visible as "previous round". Closed editions show "applications closed; next round expected <term>".

### 2.1 Roll-forward wizard (the annual task)
Admin picks a university or all, "Prepare 2027 intake":
1. **Clone** each published edition into a `draft` edition for the new year, keeping the stable fields and marking time-sensitive fields (code, deadlines, tuition, language scores, document list) as **needs verification**.
2. **Re-ingest:** the ingestion pipeline re-fetches each programme page / the central portal listing and proposes values with source quotes.
3. **Match by identity, not by code:** new listings are matched to existing programmes by university + normalised name + level + language; confident matches become the new edition; ambiguous ones go to a "match or create new?" queue; unmatched old programmes are flagged "not listed this year (discontinued?)".
4. **Diff review:** per programme, field-level diff against last year's edition (what changed: code, deadline, fee, requirements), accept/edit per field, then **publish**; bulk-accept for rows with only expected changes (date shift, new code).
5. **Publish and propagate:** emits `edition.published`; students with a saved programme get "next round is open" and the nudge to start a new plan; sitemaps and caches refresh.
6. Old edition auto-**closes** after its last deadline and **archives** after the cycle; nothing is deleted.

### 2.1a Where AI helps in the roll-forward (and where it must not decide)

AI proposes; deterministic rules and an admin decide. Nothing is published by AI alone.

| Step | AI does | Rules / admin do |
|---|---|---|
| Re-ingest | `ingest.extract`: fields with source quotes and confidence; small model for bulk, `ingest.escalate` (stronger model) only for low-confidence fields or messy pages. Unchanged pages (same content hash) are skipped, so no cost. | Validation checks (future deadline, credits vs duration, fee currency, score ranges). |
| Match | `ingest.match`: only for **ambiguous** candidates (for example similar names, same university and level); returns `same | different | unsure` with reasons and the evidence compared. | Exact and near-exact name matches are matched by code, not AI. `same` with high confidence is pre-selected, never auto-applied below a threshold; `unsure` goes to the queue. |
| Discontinued detection | `ingest.match` variant reads the university page for "no longer offered", "paused", "replaced by X"; turns "not listed this year" into "likely renamed to X" or "likely discontinued", with the quote. | Admin confirms before an edition is closed or linked to a successor. |
| Diff review | `ingest.summarize_diff`: one-line summary per programme ("deadline +1 year, fee +8%, new requirement: portfolio") and **anomaly flags** (fee more than ±25%, deadline earlier than last year, requirement removed, duration/credits changed, language score lowered). | "Expected change" for bulk-accept is a fixed rule (new code, dates shifted by about a year, nothing else changed). **A row with any anomaly flag is never bulk-accepted.** |
| Propagate | `notify.personalize`: drafts the "next round is open" message from the student's saved programmes and what changed. | Recipients come from data; sending follows consent, plan and quiet-hours rules. |

Costs and controls: batch jobs on cheap models via admin-assigned routes; all tasks are in the AI console; per-run budget cap with a cost preview before the admin starts a roll-forward; every AI suggestion stores model, prompt version and evidence for audit. Accuracy is measured on golden sets (target A4 and A11) and a model or prompt below threshold cannot be activated.

### 2.2 Ongoing maintenance
- **Staleness board:** editions not verified within N days, upcoming-deadline editions with unverified fields, and conflicting sources are highlighted; deadline-week monitoring re-checks the official pages more often.
- **Change detection:** scheduled re-fetch; a content hash change creates a review item (never auto-publishes) and shows the diff.
- **Bulk actions:** select editions, then set status, reassign university, re-run extraction on selected fields, export CSV/JSON, import corrections from a spreadsheet (validated, dry-run first, with an error report).
- **Manual edit:** a clean form with the typed requirements editor (degree level, accepted fields, grade rules, language tests and minimums, prerequisite credits, documents with limits and AI-assistance rules, selection criteria). Every field shows its source and last verified date.
- **Duplicates:** detection by name similarity within a university; merge tool preserving history and redirecting slugs.
- **Scholarship records** use the same edition/review model (REBUILD_PLAN §4.1; per-cycle amounts and deadlines).

### 2.3 Two pages per programme, and the portal hand-off

Every Swedish programme edition resolves to **two official pages**, stored as separate `program_source` records:

| Source kind | Example | Used for |
|---|---|---|
| `university_page` | `lnu.se/en/course/<programme>/vaxjo-international-autumn/` | Content: description, requirements detail, documents, tuition, scholarships mentioned, contacts |
| `admissions_portal` | universityadmissions.se search result / programme record | Identity and application data: **programme code, admission period, name, university, language, level, availability** |

**Join key = `program_code` + `admission_period`.** The portal listing is the authoritative source of "which programmes exist this round and what is their code"; the university page is the authoritative source of the content. Ingestion fetches the portal listing first (it defines the editions), then each university page.

**Admission periods are data.** An `admission_period` table holds: portal period id (currently `30`, next `31`), portal period code (`HT_2027`-style), label, term, status (`upcoming | open | closed`), round dates. Admin edits this table; nothing hardcodes "30" or "HT_2027". *(To verify during the spike: the mapping between numeric period id and code, and how both change next cycle.)*

**Portal URLs are generated, never typed.** From `edition.portal = {system: 'universityadmissions', period_code, period_id, program_code}` the app builds, via templates stored in config:
- *Add to application:* `…/intl/addtobasket?period=<period_code>&id=<program_code>`
- *Find on portal (fallback):* `…/intl/search?freeText=<program_code>&period=<period_id>&sortBy=relevance`
- *Listing crawl:* `…/intl/search?period=<period_id>&sortBy=nameAsc&programmes=true&advancedLevel=true&searchableOnly=true&languageOfInstruction=en` (paged)
Templates are versioned config so a portal URL change is a one-line admin edit with a link-health re-check.

**"Add to my application" on Uniplanr (student side).** Each programme card and plan step has **Add to my application**. It goes to Uniplanr's own redirect `/go/portal/<editionId>`, which: checks the period is open and the link healthy, records the click (for the plan's progress and for analytics), then shows a short interstitial ("You're going to universityadmissions.se. Log in there; this programme will be added to your basket") and redirects to the generated `addtobasket` URL. If the code/period no longer resolves, it falls back to the portal search URL and flags the edition for admin review.

**What Uniplanr can and cannot do.** The product itself never uses a student's portal login and never acts inside their portal account (an optional, student-controlled sharing vault for coaches exists, ADMIN_PLAN §3.3a). The redirect only opens the portal's own add-to-basket link in the *student's* browser; whether the portal adds the programme immediately for an already logged-in user or after login is the portal's behaviour, **to be verified in a spike by the owner with a real portal account**. After returning, the student confirms ("I added it") and the plan step completes; the plan shows a **batch checklist** (one link per chosen programme, since each link adds one) with the portal's maximum number of programmes from the knowledge base. No personal data ever goes into the URL.

**How scraping gets done (decided by the spike, in this order):**
1. Check universityadmissions.se terms and `robots.txt`, and whether the search page is backed by a documented/public data endpoint (it is a JavaScript app, so a plain HTML fetch returns an empty shell). If an official or public JSON/feed exists, use it. Throttle and identify the crawler.
2. Otherwise a **headless-browser crawler** (rate-limited, cached, run by Inngest) fetching the search listing pages for the configured period.
3. Always keep the **manual fallback** from the legacy tool: admin uploads/pastes the listing HTML or JSON, parsed by the same pipeline.
4. If the owner or a university gives permission, use any feed they offer.

**Link health:** a nightly job re-checks that each open edition's code still appears in the portal search; failures create review items and hide the "Add" button until resolved.

### 2.3a Scholarships

Scholarships follow the same stable-identity-plus-cycle model as programmes: `scholarship` (the scheme) → `scholarship_edition` (per cycle: amounts, deadlines, rules, source) → `scholarship_program_link` (which **programme editions** it covers, with the source of that link). Student-criteria eligibility (nationality, level, GPA, etc.) is typed on the edition and evaluated by the matching engine; the **programme link** is what the admin maintains.

**SI scholarships (yearly PDF of eligible programmes):**
1. Admin uploads the PDF (or gives its URL) in *Scholarships → SI → New cycle*; the file is stored with its hash as the source.
2. **Extraction** parses the table(s) deterministically first (PDF table/text extraction), with AI (`scholarship.extract`) only for layouts that the parser cannot read; output rows: university, programme name, programme code if present, credits, notes.
3. **Matching to editions:** exact by programme code; otherwise by university + normalised programme name (+ credits) against the current cycle's editions; ambiguous rows go to the queue; rows with no match are listed as "in PDF, not in catalogue" (often a catalogue gap, so a to-do for ingestion).
4. **Diff vs last year's list:** programmes added, removed, renamed; admin reviews; publish creates `scholarship_program_link` rows (and sets the edition's `si_eligible` flag with the PDF as source and page number).
5. Programmes in the catalogue that were SI-eligible last year but are absent this year are flagged ("dropped from the list").

**University and external scholarships (mostly on programme pages):**
- The programme-page extraction (`ingest.extract`) also returns any scholarships it finds: name, funder, amount/coverage, eligibility text, deadline, URL, source quote. These become **draft scholarships** attached to that edition.
- **Deduplication:** the same scheme appearing on many programme pages (a university-wide scholarship) merges into one `scholarship` linked to many editions; fuzzy name/URL match with admin confirmation.
- **Admin tools:** create manually; link in bulk ("all master's programmes at University X", "all programmes in field Y", "all editions in the CSV"); set scope types `list | university | all | criteria`; copy to next cycle with fields marked *needs verification*; expiry when the deadline passes.
- Every scholarship carries a source URL, quote, `last_verified`, and an owner; only reviewed and published scholarships are shown or used in matching.

**Student-facing effect:** programme pages show "Scholarships you may be eligible for"; the **Funding (Pro) plan** unlocks details and the scholarship track in the plan; Free sees the honest count only.

### 2.3b Scholarship application requirements (so each scholarship becomes a real plan)

Knowing a scholarship *exists and fits* is not enough: students need to know **how to apply for it**. Each `scholarship_edition` therefore carries a typed **requirements record**, built the same way as programme requirements (fetch, extract with quotes, validate, review, publish).

**Sources fetched per scholarship edition:** the funder's official scholarship page, its application guidelines/FAQ, linked PDFs (guidelines, forms, templates), and the university's scholarship page when it is a university scheme. Each is stored as a `scholarship_source` with URL, content hash and fetch time.

**Typed record (`ScholarshipRequirements`):**
| Field | Meaning |
|---|---|
| `application_mode` | `separate_application` (own form/portal, often after admission applications) · `automatic_with_admission` (considered when you apply to the programme) · `nomination_by_university` · `unknown` |
| `apply_url` / portal | where the student applies; whether it needs an account there |
| `eligibility_criteria` | typed (nationality/country lists, level, programme list link, minimum GPA/language, work experience, age, other), each with a source quote |
| `documents[]` | type, required/optional, language, word/page limit, format, official template or form URL, who must sign, AI-assistance policy if stated |
| `essay_prompts[]` | the **actual question text**, word limit, evaluation emphasis |
| `references` | number of recommendation letters, who may write them, how submitted |
| `selection_criteria[]` | what is assessed and weights if published |
| `deadlines` | submission deadline(s), relation to the programme admission deadline (for example "after receiving admission" or a fixed date), notification date, acceptance deadline |
| `award` | amount/coverage (tuition, living, travel), duration, conditions, obligations (return/leadership network/etc.) |
| `renewal / reporting` | if any |

Fields that cannot be read confidently are stored as `unknown` with a flag, **never guessed**; unparseable documents go to review. Extraction uses `scholarship.extract` (structured output with quotes; small model first, stronger on low confidence), validation catches impossible dates and missing apply URL, and an admin reviews the diff before publish. Year-to-year: *copy to next cycle* marks every time-sensitive field `needs verification` and re-fetches (same roll-forward logic as programmes). A staleness board lists scholarships with unverified requirements near their deadline.

**How the requirements are used**
1. **Plan:** when a student has a scholarship in their plan, the Scholarships track gets a **scholarship application sub-plan** generated from the record: one step per document/essay/reference, the apply step with link, and due dates computed from the scholarship's own deadline (or from admission date when it depends on it), plus the "check your admission status first" dependency where required. Programme-specific and scholarship-specific steps are separate and both show on the deadline timeline.
2. **Writing documents with Uniplanr:** every scholarship `documents[]` and `essay_prompts[]` item gets a **"Write with Uniplanr"** entry (see REBUILD_PLAN §4.2). The context pack uses the scholarship's own prompt, limits, selection criteria and funder values, plus the programme the student is applying to and the student's profile and story bank.
3. **Eligibility:** typed criteria feed the matching engine (T12).
4. **Reminders:** scholarship deadlines flow into email/in-app and SMS reminders (Pro/Premium) like any other deadline.

### 2.4 Ingestion sources (WS-D)
Central portal search results (legacy flow: paste HTML / upload JSON stays as a **manual fallback**), per-university pages, programme pages (AI extraction with quotes), and CSV/JSON upload. All feed the same review queue. Each source has a health status and a run history.

## 3. Admin areas (screens)

### 3.1 Dashboard
Real-time and trend metrics: new visitors, chats started, profile completion rate, matched, plans created, step completion, deadline-week activity, conversion to Pro/Premium, MRR, AI cost per plan and per active user (links to §3.10), reminders sent/failed (email/SMS), ingestion health (queue size, stale editions, failures), support/advisor backlog. Funnel view from link click to plan. No hardcoded figures.

### 3.2 Users and students
- Searchable, server-paginated list; filters: role, status, plan, country, nationality, intake, profile completeness, last active, advisor, verified phone/email.
- Detail page tabs: profile (as the student sees it, editable with reason), plans and programmes (guide progress), conversations (see §4 privacy rules), documents (metadata; content only with a grant), billing (plan, invoices, refunds, credits), notifications (sent, failed, preferences), activity, notes, audit.
- Actions: change plan/entitlements (with reason), grant or revoke documents/credits, resend verification, force logout, suspend/reactivate, **impersonate (logged, time-boxed, banner shown to the admin, student notified in the audit view)**, merge duplicate accounts, GDPR export and delete (queued, confirmed twice), add internal notes.
- Bulk: export CSV/XLSX/PDF (with column choice and role-based redaction), message a segment (email/in-app/SMS honouring consent and plan), assign advisor in bulk.
- **Not carried over:** staff editing a student's university-portal credentials, plaintext passwords by email (the opt-in vault in §3.3a replaces both); "create account for student" becomes an **invite link** the student sets their own password from.

### 3.3 Advisor workspace (Premium)
Replaces the legacy case-officer pages. Assigned-students list with SLA timers; the student's plan, profile, documents and chat summary on one screen; add notes into the plan; review a document with comments and suggested edits (versioned); mark milestones; message the student (in-app + email); capacity and assignment rules (round-robin, manual); advisor performance basics. Advisors see only their assigned students. Includes the student ↔ advisor **thread** with read state, document review states (uploaded, in review, verified, needs changes + reason), and the Premium "advisor-guided" model: advisors never hold the student's portal credentials (LEGACY_PARITY M1).

### 3.3a Portal access sharing (student ↔ coach, opt-in)

Owner decision: students may share their universityadmissions.se login with their coach, and a coach-created account may be handed to the student. This is a **student-initiated, opt-in, time-boxed** feature, built so that sharing is the exception with safeguards, not a default.

- **Where it lives:** a `portal_access` record per student and application, **encrypted at rest** (envelope encryption, same mechanism as provider keys), in its own table with its own key id; never in chat, email, logs, exports, analytics, or AI prompts; **no AI tool or background job can read it**.
- **Who can see it:** only the student and their **currently assigned Premium advisor**. Support, admin and owner roles cannot reveal it. A reveal is an explicit action that needs advisor 2FA, is recorded in the audit log (who, when, why; never the value), and notifies the student.
- **Student controls:** share / update / **revoke at any time** (revoking deletes the stored value immediately); choose the expiry; see the access history.
- **Automatic deletion:** on revoke, on reassigning the advisor, 30 days after the final admission decision or the end of the cycle, and on account deletion. Backups follow a short documented retention.
- **Consent screen (versioned, stored in the consent log):** states plainly that the portal's own terms may not allow sharing login details, that the student stays responsible for their account, to use a password they do not use anywhere else and to change it afterwards, and that Uniplanr never needs the login for any part of the product. Uniplanr's own features never use it.
- **Advisor rule:** an advisor must not submit or finalise anything in the portal without the student's explicit confirmation, recorded in the plan. This is a human advisory service agreed between student and advisor, not automation by Uniplanr.
- **Handover the other way:** if an advisor creates a portal account for a student (the legacy "done for you" flow), the credentials are delivered through this vault by one-time reveal; the student confirms they can log in and is prompted to change the password; the stored copy is then deleted.
- **Alternatives offered first:** guided screen-share and checklists.

### 3.4 Universities and files
University CRUD (name, `university_code` (the prefix in portal codes), cover image, ranking, **partnership flag** (drives the Partnerships page), status, city, country, logo, website, portal/contact, per-university application notes, fee-exemption rules), logos and documents via the file manager (storage buckets, not the web server disk), duplicate merge, linked editions overview, per-university ingestion settings.

### 3.5 Knowledge base editor (the "chatbot knowledge")
CRUD for knowledge entries (title, body, tags, applies-to, **source URL**, `last_verified`, owner), stale flags, review reminders, preview of how the chat uses it, import of the legacy `ChatbotKnowledge` rows, version history and rollback. The chat only cites entries in `published` state.

### 3.6 Step builder: tracks and steps are data, never code

Nothing about admission, scholarship, visa or pre-arrival steps is hard-coded. Admins create **tracks** and **steps**, by hand or with AI, in a builder that is at least as free as the legacy step form (tabs Basic · Video · Instructions · Buttons · Forms · Advanced, in `legacy/.../pages/admin/AdminSteps.tsx`), with the limits removed (legacy: one fixed type list, up/down reordering only, fields hard-wired to Livewire handlers, a scholarship track stored in browser local storage).

**Model**
- **Track** (admin-created): name, icon, order, entitlement gate (for example Scholarships needs Pro), scope. Defaults seeded: Admission, Scholarships, Visa/Residence permit, Pre-arrival. Admins can add more (Housing, Insurance, Arrival).
- **Phase** (optional grouping within a track) and **Step template**.
- **Step template = ordered content blocks + rules.** Blocks are composable and reorderable by drag and drop:

| Block | Admin controls |
|---|---|
| Rich text | heading, paragraphs, bullets, footer, markdown links; per-language later |
| Video / embed | URL, caption |
| Alert / callout | info, warning, error, success; optional condition |
| Buttons and links | label, icon, style, **action**: open external URL · open portal hand-off for the chosen edition · open the writing space for a document · open document upload · ask Uniplanr about this step · mark done |
| Form | fields: text, long text, email, number, date, time, select, multi-select, checkbox, file; required, help text, validation; **answers can write to the profile or create a dated event (for example visa appointment)** and then drive reminders |
| Document checklist | items from the `document_type` catalogue, required/optional, limits, "Write with Uniplanr" where a template exists |
| Programme picker | max programmes, ranking, lock after deadline (see portal hand-off) |
| Notes / officer message | shown by advisors on a student's step |
| Custom link list | official pages, each with a verified date |

- **Rules (the "freeness"):**
  - **Scope and inheritance:** a template can be global, per country/destination (`single_portal` or `multiple_portal`), per university, per programme edition, or per scholarship. The most specific scope **overrides, hides or adds to** the broader one (legacy had destination steps plus per-programme `app_steps`; this unifies them).
  - **Conditions:** show the step only if the profile/plan/context matches (nationality, EU/EEA vs non-EU tuition, degree level, language test present, plan, programme has a particular requirement, scholarship selected, previous step answer).
  - **Due date rule:** fixed date, or relative to a programme/scholarship/portal deadline (for example 14 days before), or relative to another step's completion; uses the deadline time-zone rule.
  - **Completion rule:** manual "mark done", form submitted, document uploaded, link opened then confirmed, advisor sign-off, or an event (admission result recorded).
  - **Dependencies and order:** step B waits for step A; steps can be optional, repeatable per programme, or once per plan.
  - **Owner:** student or advisor. **Reminders:** inherit defaults or override.
  - **Plan gating:** a step or track can require an entitlement.
  - **Visibility:** draft, in review, published; effective-from date.
- **Versioning and impact:** every publish creates a version. Before publishing the builder shows **how many active plans are affected** and lets the admin choose: *new plans only*, or *add to existing plans* (only adds or updates open steps; completed steps and student answers are never changed or removed; students are notified of changes that matter).
- **Preview and simulate:** render the track as a student would see it for a sample profile, programme and date, with computed due dates, and run "what if" (change nationality, edition, deadline) before publishing.
- **Import:** a one-time ETL converts the legacy step JSON (`study_destinations` application/visa/scholarship steps and `programs.app_steps`) into templates; Livewire-specific handlers (`jsId`, `wireClick`, `wireModel`) are dropped; **the legacy `externalAccount` (portal login) block is never imported**.
- **New block types are code** (an RFC to the contracts); everything else is admin data, so adding a step, a track, a country or a rule never needs a deploy.

**AI in the step builder** (admin-initiated, always a draft the admin edits and approves; never publishes):
- **Generate from a source:** paste a URL, PDF, or text (a university's "how to apply" page, the portal guide, an embassy page, a scholarship guideline) plus a scope, and AI (`steps.generate`) proposes a track or steps in the template schema with **source quotes**, due-date rules and document checklist.
- **Generate from a prompt:** "Create the residence-permit track for non-EU students with the stages and documents" using the knowledge base as grounding; unknowns are marked, not invented.
- **Improve and check:** `steps.improve` rewrites wording to the tone rules, simplifies, finds missing steps against the knowledge base and portal rules, checks that links resolve and are current, flags steps with no source, suggests due-date rules and conditions.
- **From ingestion:** per-programme application steps found on a university page become **draft programme-scope overrides** in the review queue (ingestion can propose them; the admin approves).
- **Translate** (later). All generated content stores model, prompt version and sources for audit.

The student side renders only block types, so a new step needs no student-app change. Engine: WS-F; builder UI: WS-J.

### 3.7 Plans, coupons and payments

Plan and price config (per provider product/price mapping), entitlement limits (documents per period, SMS cap, AI budget) as data, coupons and promotions (code, percent, expiry, usage caps; legacy "promotion tasks" deferred), payments list, refunds and disputes, failed-payment follow-up, invoices.

**Payment providers (admin-managed):** Stripe, Paystack, Flutterwave and Remita are all supported through one `PaymentProvider` adapter interface, and each is **off until the admin configures it**. This matters because some require business approval: the admin adds only the ones that are approved.
- **Provider settings page:** for each provider: enabled/disabled, **test or live mode**, credentials (see below), webhook URL and secret with a verify button, supported currencies and countries, supported methods (card, bank transfer, USSD, mobile money where the provider offers them), and a **test connection** button that makes a harmless API call.
- **Routing rules:** which provider is offered by student country and currency (for example a Nigerian student sees Paystack/Flutterwave/Remita/cards; others see Stripe), a priority order, and fallback to the next provider when one is down or disabled; the student can choose among those offered.
- **Credentials handling (the one rule change from the first plan):** admins can enter keys in the UI, but they are **write-only** (shown masked, never read back), stored **encrypted at rest** (envelope encryption with a master key held in the environment/secret manager, or Supabase Vault), changeable only by the `owner`/`billing_admin` permission with 2FA and a recent re-login, every change **audit-logged** (who, when, which provider, never the value), and rotation supported. Environment variables remain a supported alternative and take precedence if set. Keys never reach the browser, logs, or exports.
- **One order model:** every payment is an `order` with a provider reference, status (`pending | paid | failed | refunded | partially_refunded | disputed`), amount, currency, and idempotency key; webhooks (signature-verified, replay-safe) are the source of truth; reconciliation job compares provider records with orders daily; refunds go through the provider's API where supported, otherwise are marked manual.
- Provider-specific details (APIs, fees, webhook formats, settlement currencies, approval requirements) are verified against each provider's current documentation at implementation time.

### 3.8 Email, SMS and notifications
Template editor with variables, preview, test send; trigger/rule list with on/off and last-run (welcome, verification reminder, profile completion, recommendations, abandonment, deadline alerts, re-engagement, payment reminders ported from legacy `EmailTriggerService`); queue and delivery log with retry, bounces, SMS cost and delivery status; segment broadcast with dry-run and send approval; **1:1 composer** on the user page (inserts recommended programmes/universities/plans); legacy defaults for send limits and alert thresholds (LEGACY_PARITY M10); provider connection tests (Brevo, SMS).

### 3.9 Content and community
Blog/guides CMS for SEO (categories, drafts, scheduled publish, images), required checks and audit. Forum/comments: ship **only if** the owner wants it; if so include reporting and moderation queue. (Legacy forum had no moderation UI.)

### 3.10 AI console (new)
Providers (Anthropic, OpenRouter) with key status and connection test; **models** (add, price, capabilities, enable/disable); **task routes** (primary + ordered fallbacks, parameters, per-plan overrides, canary); test-before-activate with golden prompts; health and error rates; spend by task/model/plan with budgets and alerts; kill switch per model and a global "AI off, templates only" switch. Details: REBUILD_PLAN §3.1, `WS-N`.

### 3.11 Settings, audit and system
Site settings (name, logos, legal documents, maintenance mode, feature flags), email verification policy, retention settings, **audit log viewer** (who, what, before/after, IP, filter and export), error and job monitor (Inngest runs, failed jobs, retry), data requests queue (export/delete).

## 4. Roles, permissions, security (non-negotiable)

- **RBAC with scoped permissions**, not a boolean: roles `student`, `advisor`, `support`, `content_editor`, `catalog_contributor` (submits for review, sees only own submissions), `catalog_manager` (approves), `admin`, `owner`; permissions are named (`users.read`, `users.impersonate`, `catalog.publish`, `billing.refund`, `ai.routes.edit`, `knowledge.publish`, …) and checked **server-side on every route, server action and API**, derived from the session, never from an id in the URL. One central `can(user, permission, resource)`; a lint/test fails any admin route without it.
- **Admin routes sit behind middleware** (`requireRole`), the admin app is a separate route group with stricter headers and rate limits; admin sign-in requires **2FA**; session timeouts shorter than the student app; optional IP allow-list.
- **Audit log** for every admin write and every sensitive read (viewing a student's conversation or documents, impersonation, exports): actor, action, target, before/after, reason, time, IP; append-only; visible to owners.
- **Privacy by role:** advisors see only assigned students; support sees profiles but not document contents; conversation transcripts are viewable only for a stated reason (logged) or when the student shared them; exports redacted by role; bulk exports require `users.export` and are logged.
- **Dangerous actions need confirmation and a reason:** refunds, deletes, role changes, publishing a route change, bulk messages; destructive deletes are soft by default with a retention window.
- **Safe fetching:** the ingestion fetcher allow-lists domains per source and blocks internal addresses (the legacy "proxy" fetched DB-supplied URLs server-side).
- **No debug endpoints or database info routes** in any environment; no secrets in client code; mass-assignment guarded (a user can never set their own role).
- Test plan owned by WS-Q: every admin route/action × every role matrix must pass; unauthenticated and wrong-role calls return 401/403 and are logged.

## 5. Build order for WS-J (so it stays parallel)

1. Shell, RBAC, audit log, 2FA, dashboard skeleton (needs WS-B, WS-C).
2. AI console (needs WS-N) and knowledge editor (WS-F) — unblocks chat work.
3. Catalogue: universities, programme/edition CRUD, review queue, roll-forward wizard (needs WS-A, WS-D).
4. Users, advisor workspace (needs WS-B, WS-L, WS-M).
5. Plans/coupons/payments, email/SMS console, content, system pages (WS-L, WS-K).

## 6. Admin targets

| ID | Target |
|---|---|
| A1 | RBAC matrix test: every admin action × every role; 0 routes without a permission check; no admin id accepted from URL/body as authority |
| A2 | Audit: 100% of admin writes and sensitive reads logged; audit log append-only |
| A3 | **Roll-forward:** from a published year's catalogue, produce next year's draft editions, ingest, diff, and publish in under one working day of admin effort for 500 programmes; 0 silent overwrites; every change visible in a diff; old edition still reachable and student plans keep their deadlines |
| A4 | Code change handling: a programme whose code changed is matched to its previous identity (≥ 95% on the golden set), ambiguous ones go to a queue, old codes still resolve |
| A11 | AI assistance in roll-forward: anomaly flags catch ≥ 95% of seeded bad changes (fee spike, earlier deadline, removed requirement) on a test set; **0 AI-only publishes**; `ingest.match` agrees with expert labels ≥ 95% on ambiguous pairs, and every `same`/`unsure` verdict carries its evidence; cost preview shown before a run and per-run cap enforced | 
| A12 | Portal hand-off: for every open edition, the generated add-to-basket and search URLs match the portal's format; link-health job detects a removed/renamed code; redirect logs clicks, never puts personal data in the URL, and falls back to search when the code fails; period ids/codes come from the `admission_period` table only |
| A13 | Scholarships: SI PDF → matched links with ≥ 98% of rows either matched or explicitly queued (none dropped); diff vs previous year shown; every programme link has a source; dedupe merges one scholarship across programmes; no scholarship published without review |
| A14 | Scholarship requirements: for the launch set of scholarships, every published edition has `application_mode`, apply URL, deadlines, document list and essay prompts with source quotes (or explicit `unknown` flags); ≥ 95% field accuracy on a labelled sample; each requirement item becomes a plan step with a due date and a "Write with Uniplanr" entry where it is a document | 
| A15 | Step builder: an admin can create a new track and steps (all block types, conditions, due-date and completion rules, scope override) and publish it without a deploy; preview/simulate matches the student's rendered plan; publishing shows affected plans and never alters completed steps or student answers; AI generation from a URL/PDF/prompt produces a valid draft with source quotes and cannot publish; legacy step JSON imported with 0 credential fields | 
| A16 | Payment providers: Stripe, Paystack, Flutterwave and Remita adapters behind one interface, each enableable with admin-entered write-only encrypted keys; test-connection works; routing by country/currency; webhook signature and idempotency tests per provider; no key ever returned by an API, logged or exported | 
| A5 | Catalogue freshness: dashboard shows stale editions; no published edition with unverified deadline fields within 30 days of its deadline |
| A6 | User management: server-paginated list < 500 ms for 100k users; bulk export, segment message and advisor assignment work with dry-run |
| A7 | Impersonation: time-boxed, banner, logged, blocked for owners and for payment actions |
| A8 | AI console: model add/test/activate/rollback works without deploy; disabling a model takes effect in < 60 s (REBUILD_PLAN E9) |
| A9 | Knowledge editor: every chat-citable entry has source URL and verified date; stale entries flagged automatically |
| A10 | Accessibility and usability: admin keyboard-navigable, usable at 1024 px, tables with saved filters and CSV export |
