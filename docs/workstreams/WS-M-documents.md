# WS-M Documents and AI drafting

**Mission:** help students prepare the documents the portals ask for.

**Owns:** `src/modules/documents/**`, `src/app/(student)/documents/**`.

**Provides:** upload (direct to Blob/S3), list/versions/share, text extraction from PDFs, `draftDocument(type, profile, program)`, checklist status per programme.

**Deliverables:** encrypted storage with signed URLs and virus scan hook; versioning and sharing (advisor access via explicit grant); document checklist tied to each guide's required documents; AI drafting for SOP/CV/motivation letters using profile + programme context with edit-and-compare UI and honesty guardrails (no fabricated achievements; drafts clearly marked); transcript parsing to propose profile fields (feeds WS-G, always confirm-before-save); PDF export.

**Targets:** T8; files > 10 MB handled via direct upload; PII never sent to a model without need; retention and delete respected (E6); prompt-injection tests with hostile documents.

**Legacy reference:** `legacy/app/Livewire/DocumentPreview.php`, `Template`/`Document*` models, resume wizard in `legacy/resources/js/react-dashboard`.
