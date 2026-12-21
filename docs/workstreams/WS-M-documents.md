# WS-M Documents and AI writing from programme context

**Mission:** the writing space where a student turns a programme's required document (SOP, CV, motivation letter, scholarship essay) into a strong draft, with the programme's context already loaded. See REBUILD_PLAN §4.2.

**Owns:** `src/modules/documents/**`, `src/app/(student)/documents/**`, `evals/documents/**`.

**Writing targets:** programme editions **and scholarship editions** (`ScholarshipRequirements.documents[]` and `essay_prompts[]`). **Consumes:** `catalog` (programme + typed `DocumentRequirement`s), scholarships (requirements, prompts, criteria, funder values), `matching` (why it matched), `accounts`/profile, `knowledge` (what universities look for), `billing` (`getEntitlements`, `consumeDocumentSlot`, budget), `guides` (step ↔ document). **Provides:** `startDocument(user, programId, type)`, `buildContext(project)`, `interview(project)`, `draft(project)`, `revise(project, instruction)`, `check(project)`, `export(project, format)`, upload/versions/share, checklist status per programme.

**Deliverables**
1. **Context pack builder** (target = programme edition or scholarship edition; scholarship packs use the scholarship's verbatim prompt, limits, selection criteria, funder mission, plus the programme applied to) (`contracts/document-context`): programme facts and selection criteria, the university's own guidance, word/page limit and format, AI-assistance policy; student profile; match reasons; scholarship context; relevant knowledge entries; the student's other documents for consistency. Deterministic assembly, versioned, inspectable by the student ("what Uniplanr knows").
2. **Interview-first flow:** 3–6 targeted questions to collect real stories; answers saved to the student's reusable "story bank" (private) for later programmes (adapting to another programme reuses it, so costs less).
3. **Editor:** side-by-side draft, version history, paragraph-level "improve", tone/length controls, **limit meter** against the programme's rule, visible placeholders for unknowns, export PDF/DOCX.
4. **Checks:** programme facts in the draft verified against the catalogue (0 hallucinated facts), compliance with limits, coverage of the programme's selection criteria, consistency with the CV.
5. **Plan integration:** every required document in the plan is a "Write with Uniplanr" entry point; exporting marks the checklist item ready; the student uploads it to the portal themselves.
6. **Plan limits:** a document slot is consumed on the first draft of a programme+type (not when opening the editor); revision allowance per document; clear usage meter; when slots run out the student keeps full access to existing documents and the templates/guidance, with a single upgrade offer.
7. **Storage and privacy:** encrypted storage, signed URLs, virus-scan hook, retention and delete (E6); sharing only by explicit grant (advisor review for Premium); PII minimised in prompts.
8. **Transcript/CV import** to propose profile fields (feeds WS-G; always confirm-before-save).

**Legacy parity (S17, M7, M14, M19):** per-programme/scholarship folders auto-created, "All documents", versions with restore, soft delete with a purge job (tested; the legacy purge never ran), metadata (word count, language, `is_ai_generated`), DOCX text extraction on upload, canonical `document_type` catalogue shared with requirements, review states for advisors. Public folders and peer sharing are dropped; sharing is only with the student's advisor by grant. Template editor for writing templates (via WS-J).

**Integrity rules (non-negotiable):** drafts are a starting point the student must edit and the UI says so; show the university's AI-assistance rule before starting; never fabricate achievements, grades or references; never reuse other students' content; prompt-injection hardening for uploaded documents.

**Targets:** T18, T14 (draft in ≤ 5 min; 0 hallucinated programme facts; 100% limit compliance; 0 invented personal facts), T8, T11 (limits enforced server-side), E6; files > 10 MB via direct upload; eval suite in `evals/documents` runs in CI.

**Out of scope:** payments (WS-L), chat orchestration (WS-G; it calls this module's `startDocument`), extraction of requirements (WS-D).

**Legacy reference:** `legacy/app/Livewire/DocumentPreview.php`, `Template`/`Document*` models, resume wizard in `legacy/resources/js/react-dashboard`, `legacy/app/Services/GPTService.php`.
