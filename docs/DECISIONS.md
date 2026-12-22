# Decisions made on your behalf (read in the morning)

You asked me to build end to end and use my recommendation wherever a decision came up. Each one is listed here with the reason, so you can overrule it. Newest at the bottom. Nothing here spends money or touches production.

| # | Decision | Why | How to reverse |
|---|----------|-----|----------------|
| D1 | UPDATED: you confirmed the old Supabase tables were fake test data, so I dropped all 14 (plus the old auth trigger, helper functions and `app_role` enum) on 2026-12-22. The `public` schema is empty; schema v2 is applied there or in a `uniplanr` schema (see docs/supabase.md). | You said delete them. I first held back because I had mislabelled them as empty. | Not reversible (no data kept). |
| D2 | Integration happens on branch `integration/m0`. It is merged to `main` only after typecheck, lint, tests and build pass. Nothing else is pushed. | You said to merge once everything checks out. | Revert the merge commit. |
| D3 | Next.js stays on 16.4.2 during integration, then is upgraded in a separate commit with `next upgrade` once M0 is green. | Three agents saw a security notice. A mixed upgrade would hide which change broke what. | Revert that commit. |
| D4 | Placeholder data stays flagged `unverified` and is never shown as fact: AI model prices, language-test and grade-scale tables, portal programme limit and fees. | Only you can source these. | Replace with verified values. |
| D5 | Pricing and the free AI allowance stay as placeholder plan rows with prices of 0 and payments disabled. | Pricing is your commercial call. | Edit in the admin plans screen. |
| D6 | Payment providers (Stripe, Paystack, Flutterwave, Remita) all stay disabled with no keys. | Keys and approval are yours. | Enable in admin when ready. |
| D7 | Supabase region stays eu-north-1 (the existing project). Staging and production share one project for now. | Moving costs money and time. | New project later, run the same migrations. |
| D8 | The only hard start blockers in production are `DATABASE_URL`, `AUTH_SECRET`, `CRYPTO_MASTER_KEY`, `APP_URL` / `NEXT_PUBLIC_APP_URL`, and any module that resolves to fake or in-memory. A missing AI key, `BREVO_API_KEY`, Inngest keys, Supabase storage keys or Turnstile keys is a warning: the site starts, `/api/health` answers 200 with `status: "degraded"` and a `warnings` list. | You enter model and payment keys in the admin screens after deploy, so the site must start without them. | Move a line from `productionWarnings` to `productionProblems` in `src/server/config.ts`. |
