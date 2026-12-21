# WS-I Student workspace

**Mission:** after the chat, the place a student returns to: plan, progress, deadlines, documents.

**Owns:** `src/app/(student)/**` (`/dashboard`, `/plan/[id]`, `/profile`, `/saved`, `/settings`).

**Consumes:** `guides`, `matching`, `documents`, `notifications`, `accounts`, `chat` (deep links). **Provides:** pages only.

**Deliverables:** dashboard (next actions, upcoming deadlines, progress per programme); plan view with the four tracks, step detail (actions, links, documents, mark done, ask Uniplanr), multi-programme comparison; editable profile with change impact ("your matches changed"); saved programmes; notification preferences; data export/delete UI; premium upsell placed where an advisor helps (not a paywall on the core plan).

**Targets:** all of the plan is usable without payment; step completion updates progress instantly (optimistic UI); keyboard-accessible; works at 375 px width; e2e: chat → account → plan → mark steps done → reminder preference saved.
