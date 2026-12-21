# Decisions made on your behalf (read in the morning)

You asked me to build end to end and use my recommendation wherever a decision came up. Each one is listed here with the reason, so you can overrule it. Newest at the bottom. Nothing here spends money or touches production.

| # | Decision | Why | How to reverse |
|---|----------|-----|----------------|
| D1 | The existing Supabase tables (`programs` 760 rows, `universities` 10,191, `countries` 195, `user` 3, `student_profile` 7) are NOT dropped. The v2 schema goes into its own Postgres schema `uniplanr` in the same project. | Earlier I called these tables empty, which was wrong. They look like a real catalogue import, so dropping them is irreversible loss for no gain. | Drop schema `uniplanr` and the old tables whenever you choose. |
| D2 | Integration happens on branch `integration/m0`. It is merged to `main` only after typecheck, lint, tests and build pass. Nothing else is pushed. | You said to merge once everything checks out. | Revert the merge commit. |
| D3 | Next.js stays on 16.4.2 during integration, then is upgraded in a separate commit with `next upgrade` once M0 is green. | Three agents saw a security notice. A mixed upgrade would hide which change broke what. | Revert that commit. |
| D4 | Placeholder data stays flagged `unverified` and is never shown as fact: AI model prices, language-test and grade-scale tables, portal programme limit and fees. | Only you can source these. | Replace with verified values. |
| D5 | Pricing and the free AI allowance stay as placeholder plan rows with prices of 0 and payments disabled. | Pricing is your commercial call. | Edit in the admin plans screen. |
| D6 | Payment providers (Stripe, Paystack, Flutterwave, Remita) all stay disabled with no keys. | Keys and approval are yours. | Enable in admin when ready. |
| D7 | Supabase region stays eu-north-1 (the existing project). Staging and production share one project for now. | Moving costs money and time. | New project later, run the same migrations. |
