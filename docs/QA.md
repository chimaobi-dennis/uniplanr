# QA: end-to-end tests (WS-S)

Playwright, `tests/e2e/**/*.e2e.ts`, two projects: `mobile` (375x812) and `desktop` (1280x800).

## Run
```bash
npx playwright install chromium   # once
npm run e2e                       # starts `next dev` on :3100 (or reuses one), known issues are skipped
npm run e2e:strict                # E2E_STRICT=1: known-issue tests run for real (use to confirm a fix)
E2E_BASE_URL=https://staging.example npm run e2e   # against a running deployment (no webServer)
```
The webServer runs with `E2E_AUTH=1 MODULE_ACCOUNTS=real MODULE_ALL=fake` (accounts is the real cookie service with in-memory store; every other module is its fake) and `APP_URL`/`NEXT_PUBLIC_APP_URL` = the base URL. Visitors start with analytics consent declined (storageState in `playwright.config.ts`) so the banner does not cover the page; `consent.e2e.ts` uses an empty state.
`next dev` on this Next version may exit once with an upgrade-reminder notice; Playwright then reports "webServer was not able to start". Re-run. Base URL is 127.0.0.1 (not localhost) so IPv6 resolution cannot refuse connections. If Playwright reports "Process from config.webServer was not able to start" right after a previous run, wait a few seconds and retry (the previous `next dev` still holds `.next/dev/lock`).

## Helpers (`tests/e2e/helpers`)
- `auth.ts`: `signInAs(context, role, baseURL)` sets cookie `uniplanr-e2e-session=<role>` (WS-B hook); `seedUser`, `readOutbox`, `waitForMail` use `/api/e2e/seed-user` and `/api/e2e/outbox`.
- `known.ts`: `knownIssue("WS-X", "why")` as first line of a test. Skips (fixme) unless `E2E_STRICT=1`. The test body is the acceptance check for the fix; delete the call when the owner ships it.
- `legacy.ts`: crawler that fails on any link to `uniplanr.com` (mailto and text are fine).
- `env.ts`: admin prefix (`/admin`, override `E2E_ADMIN_PREFIX`), seed data names, unique emails.
- `a11y.ts`: axe WCAG 2.1 A/AA, fails on serious/critical.

## Coverage
| Spec | What |
|---|---|
| `public` | home, programme list to detail (dates in Europe/Stockholm, tuition, requirements), 404, no links to legacy uniplanr.com (crawl) |
| `layout` | no horizontal overflow, main landmark, nav on mobile (menu button) and desktop |
| `a11y` | axe on public pages; signed-in pages in `student`, admin in `admin` |
| `chat` | anonymous chat start, send/reply, prompts, deep link validation, history, API limits, stranger cannot read a conversation |
| `auth` | register + mailed verify link + login, wrong password, `?next`, open-redirect, protected redirects, reset without enumeration |
| `claim` | guest chat survives sign-in (known issue) |
| `student` | empty dashboard/profile/plan redirect, SMS gated on free, usage meter, advisor teaser, delete confirm |
| `portal` | programme page to `/go/portal/<edition>` interstitial, tracked `out` route, unknown edition |
| `admin` | RBAC per screen x 7 roles (anonymous, student, staff), forged cookies, owner screens: providers (masked keys), AI console tabs, plans (reason required), audit; axe at 1024px |
| `consent` | banner equal-weight choice, persists |
| `journeys/*` | legacy `$2y$` login (real); plan gating, checkout, reminders (known issues, contract notes inside) |

## Known issues (owner WS) found by this suite
Status as of the last run. "Fixed" means a peer reported a fix on its own branch that is not merged here yet.
| # | Owner | Defect | Test |
|---|---|---|---|
| 1 | WS-J1 | Admin screens are in the `(admin)` group at `/dashboard`, `/users`, `/plans`... Route groups add no prefix: `(admin)/dashboard` and `(student)/dashboard` resolve to the same path and the whole app returns 500 once both merge; `proxy.ts` guards `/admin`. Asked to move under `/admin/*`. Local runs used a scratch rewrite. | all admin specs assume `/admin/*` |
| 2 | WS-J1 | Role without permission gets HTTP 500 (AppError thrown from the page), not 403 | `admin` "proper 403" |
| 3 | WS-0 | `selectModule` cache is per bundle in Next dev: route handlers, actions and pages see different in-memory fakes (chat history empty after sending, seeded users cannot log in, outbox empty). Fix: cache on `globalThis`; same for accounts `real.ts` singletons | chat history, `auth`, `claim` (all pass only with that fix; scratch run) |
| 4 | WS-B | `msgOf()` uses `instanceof AppError`; fails across bundle layers, wrong password shows "Something went wrong" | `auth` wrong password |
| 5 | WS-B / WS-G | `/chat` as a first-time visitor sets the guest cookie during render and crashes | `chat` first-time visitor |
| 6 | WS-0 | No start-up wiring: chat claim participant not registered, claim does nothing | `claim` |
| 7 | WS-H | `program-card` `<li>` lacks `relative`: stretched link misplaced, clicks land on another card | `public` programme list |
| 8 | WS-C | `src/lib/links.ts` pointed header/footer to legacy uniplanr.com (fixed on claude/design-system-c50c62) | `public` crawl |
| 9 | WS-C | Consent banner covered the chat Send button (fixed on design-system branch, now in flow) | `consent` |
| 10 | WS-I | `/go/portal/<id>` crashes for anonymous visitors (`requireUser` AppError unhandled); should redirect to login | `portal` anonymous |
| 11 | WS-I / WS-C | Student pages nest `<main>` in `<main>` | `student` axe |
| 12 | WS-M / WS-L | `/documents` shows "pro plan, 3 of 3 left" while `/settings` shows free "1 of 1 left" for the same user (FREE fixture has docs 0 in admin plans too) | `student` documents |
| 13 | WS-G | Fake chat `getTranscript` ignores actor (any id readable); re-check with MODULE_CHAT=real | `chat` stranger |
| 14 | WS-H | `new Date()` during prerender on `/programs`, `searchParams` outside Suspense on auth pages (dev logs; will fail `next build` prerender) | none (log only) |

## Blocked on missing hooks (contract tests are in place as `knownIssue`)
- Seed a profile/plan without chat: `POST /api/e2e/seed-profile` (asked of WS-B). Unlocks chat to plan, scholarship teaser vs full, plan survives reload.
- Switch a user's plan and inject spend: `POST /api/e2e/set-plan`, `/api/e2e/spend` (WS-L). Unlocks free vs pro gating, SMS enablement, budget degrade.
- Notifications outbox + clock (WS-K).
- WS-J2 pages: `/admin/catalog` (programme + edition create), `/admin/steps` (step builder), ingestion review.
- WS-L: `/pricing`, checkout, webhooks. WS-M: documents start/slot consumption (branch claude/documents-ea540f conflicts with chat on merge: `src/modules/chat/api.ts`).

## Fix status reported by owners (not yet verified in a merged run)
#1 WS-J1 moved admin to /admin/* (claude/admin-core-72acf6). #3 WS-0 `globalSingleton` on ws-0/foundations db91bcf; accounts uses it (43c7233). #4/#5 WS-B 227409f (`peekActor()` for renders). #7 WS-H 220ca3b. #8/#9 WS-C. #14 WS-H 25f1e98 (/programs); `[slug]` Suspense notice is deliberate (keeps unknown slug a 404). Seed hook `POST /api/e2e/seed-profile` exists (WS-B) and is used by `journey-plan.e2e.ts`.
New: #15 WS-I Prisma-under-fake crash fixed (6c92ca4) and portal anonymous redirect verified in a merged run. #16 fixed (WS-I 14256b8): seeded profile now yields a plan; `journey-plan.e2e.ts` passes (4 tracks, steps, reload). Open #18 WS-I: with accounts real + e2e cookie, Mark done (clicked 6s after load) leaves progress at 0/2 even after reload; WS-I sees it work with fake accounts. WS-J2 URLs: /admin/catalog, /admin/steps, /admin/ingestion on claude/admin-catalogue-7d4526 (no "create track" form yet); those tests are still fixme.
A merge of all of the above except billing/ai-gateway needs `@ai-sdk/anthropic`, `@openrouter/ai-sdk-provider`, `ai` installed (student/documents import src/modules/ai).

Verified in a merged run: #12 WS-M documents slot meter now agrees with settings (fake delegates to billing). #17 fixed (WS-M): /documents/start now renders for ed_ds_ht2027 (verified). #19 was a hydration race in my test (fixed with retry): Start opens the project; WS-M consumes the slot at the first AI draft, so that part is a stub. Malformed target still shows no visible not-found text (known issue).

## Re-check when integration/m0 moves
`git merge integration/m0`, run `npm run e2e:strict`, remove `knownIssue(...)` lines that now pass. At the time of writing integration/m0 equals main (no module merged).

## Base URL must be `localhost`, not `127.0.0.1`

Next 16 dev blocks `/_next` resources requested from a non-allowed origin, so on `http://127.0.0.1:3100` React never hydrates (buttons have no React props, clicks do nothing, HMR websocket fails). This was the root cause of the "Mark done does nothing" (WS-I) and documents-start-page hang (WS-M) symptoms — not their bugs. The config now uses `http://localhost:3100`; if you must use 127.0.0.1, set `allowedDevOrigins: ["127.0.0.1"]` in next.config.ts.


## Strict e2e run, 22 December 2026 (launch plumbing 7)
`E2E_STRICT=1 npx playwright test` (next dev, fakes, 2 browsers): **195 passed, 6 skipped, 7 failed** before retries. The 7 are three known defects, each on both browsers, plus one load flake.
- Removed 8 stale `knownIssue()` gates whose tests now pass for real: wrong-password message, history page for a first-time visitor, consent banner vs Send, anonymous portal redirect, programme card click, no legacy uniplanr.com links, documents meter agrees with settings, single main landmark.
- Still gated, with the reason corrected: admin refusal is a 200 (content never leaks) instead of 403; the fake chat ignores the actor (the real service refuses, now unit-tested); claim-after-register (needs real chat; login after UI registration did not land in that run: look at this); 16 stub journeys whose bodies were never written (catalog, steps and ingestion screens exist now, so those only need tests; plan gating, checkout, reminder channels, chat-to-plan need set-plan, spend and outbox hooks).
- Fixed flaky shared state: tests that change state or need an empty account now sign in as a fresh user through the login form (`signInFresh`), because the shared `student` cookie is one identity for the whole server and parallel projects were stepping on each other (plan progress, started documents, "no profile yet").
- The admin matrix test no longer asserts a non-200 status for refused roles (it asserts no content leak and a visible refusal); the 403 test above keeps the status gap visible.
- Flake: one auth test (mail wait or first compile) fails about one run in a few under load on `next dev`. CI uses two workers and one retry.
- A mobile `/programs` horizontal overflow of 49px appeared once in the strict run and not in three others: unconfirmed, worth a look at 375px.
