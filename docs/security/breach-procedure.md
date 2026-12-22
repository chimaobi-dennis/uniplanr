# Personal data breach procedure (draft)

Status: **draft for the owner and counsel to adopt.** The clocks below come from the GDPR (72 hours to the regulator) and the Nigeria Data Protection Act 2023 (72 hours to the NDPC); confirm which regulators apply and fill in the contacts before launch.

## What counts
Any event that causes accidental or unlawful loss, alteration, disclosure of, or access to personal data: leaked database credentials or API keys, an authorization bug that showed one student's data to another, a misdirected email or SMS, a lost laptop with access, a vendor telling us they were breached, a scraped or exposed storage bucket.

## Roles (fill in names and phones)
- **Incident lead**: owner.  Decides severity and who is told.
- **Technical lead**: finds, contains and fixes.
- **Communications**: writes the notices.
- **Counsel / DPO**: judges whether notification is required.
- Regulator contacts: EU/UK supervisory authority for the users' country; NDPC (Nigeria). Add links and email addresses.

## The first hour
1. **Write down the time you found out.** The 72 hours start when we become aware.
2. **Contain.** Rotate the exposed secret (Supabase service key, Anthropic/Brevo/Twilio/Termii keys, `AUTH_SECRET`, payment keys, vault master key), sign out all sessions (clear the `session` table), disable the affected feature with its env switch, or put the site in maintenance. Do not delete logs or data: preserve them.
3. **Open an incident note** (date, who, what is known, what is not). Keep a running timeline.
4. **Tell the incident lead** and counsel.

## Scoping (first day)
- Which data, which people, how many, which period. Sources: the admin audit log (hash-chained, 24 months), `ai_usage` and delivery tables, Vercel and Sentry logs (redacted), the vendor's own incident report.
- Was the data readable? Vault entries and passwords are encrypted or hashed; chat and documents are plain text in the database.
- Is it ongoing? Is it fixed?

## Decide on notification (within 72 hours of awareness)
- **Regulator**: required unless the breach is unlikely to risk people's rights. When in doubt, notify; a late notice needs reasons.
- **People affected**: required when the risk to them is high (for example identity documents, grades, portal credentials, or a login compromise). Say what happened, what data, what we have done, what they should do (change password, watch for phishing, contact), and a contact point.
- **Vendors and partners**: if a vendor is the source, ask for their report and their notification timeline in writing.
- Payment-card data is held by the payment providers; notify them if their credentials or webhooks were involved.

## Afterwards
- Fix the cause and add a test that would have caught it (the route-authz inventory and security eval suites exist for this).
- Record the breach, even if no one had to be told, in the breach register (date, summary, data, number affected, decision and reason).
- Review within two weeks: what we missed, what to change, what to tell users.

## Templates
Short templates for the regulator notice and the user email belong here once counsel has reviewed them. Until then use the headings under "Decide on notification" as the outline.
