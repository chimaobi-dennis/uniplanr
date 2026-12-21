# WS-I Student workspace

**Mission:** after the chat, the place a student returns to: plan, progress, deadlines, documents.

**Owns:** `src/app/(student)/**` (`/dashboard`, `/plan/[id]`, `/profile`, `/saved`, `/settings`).

**Consumes:** `guides`, `matching`, `documents`, `notifications`, `accounts`, `chat` (deep links). **Provides:** pages only.

**Deliverables:** dashboard (next actions, upcoming deadlines, progress per programme); plan view with the four tracks, step detail (actions, links, documents, mark done, ask Uniplanr), multi-programme comparison; editable profile with change impact ("your matches changed"); saved programmes; notification preferences (channels per reminder type, verified phone number, quiet hours; SMS shown as a Pro feature with an upgrade link for Free users); data export/delete UI; upgrade surfaces placed where they help: the scholarship teaser ("N scholarships may fit you") links to Pro, and "get a human advisor" appears on document review and stuck steps. **The admission plan is never behind a paywall.** Usage meter (documents left, AI budget) is visible; each required document in a programme's plan has a **"Write with Uniplanr"** button that opens the writing space (WS-M).

**Step renderer:** renders any step from its block list (no per-step code); form answers saved to profile/events; action buttons handled by a fixed action registry (external link, portal hand-off, writing space, upload, ask Uniplanr, mark done).

**Legacy parity (S1–S3, S5, S8, S16):** decision/accept-offer UI, programme ranking with lock state, visa appointment form, student ↔ advisor thread (Premium) with unread badge, chat history and transcript download, visible activity timeline (who changed what).

**Scholarship applications:** each scholarship in the plan opens a detail view (how to apply, deadline, documents/essays/references with limits and prompts, apply link) with a "Write with Uniplanr" button per document/essay.

**Portal hand-off UI:** "Add to my application" on programme cards and plan steps opens `/go/portal/<edition>` interstitial then the portal link; batch checklist with the portal's programme limit, per-programme states (clicked, confirmed added), "I added it" confirmation; never asks for portal credentials.

**Targets:** T16; all of the plan is usable without payment; step completion updates progress instantly (optimistic UI); keyboard-accessible; works at 375 px width; e2e: chat → account → plan → mark steps done → reminder preference saved.
