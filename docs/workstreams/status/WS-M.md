# WS-M status (branch claude/documents-ea540f)

## Done
- `src/modules/documents`: context-pack builder (deterministic, `doc-ctx/1:<hash>`, inspectable "what Uniplanr knows", never sends name/DOB/phone/passport); interview + private story bank (reuse across programmes); drafts/revise/paragraph improve/tone/length; versions + restore (new version); limit meter and server-side compliance (retry, then deterministic trim); checks (programme facts vs catalogue, foreign-programme names, unsupported personal numbers/orgs/referees, criteria coverage, CV consistency); repair replaces unverifiable sentences with visible placeholders; slot consumed on first AI draft only (idempotent, budget checked first), revision allowance, usage meter, single upgrade offer, templates always free; store (folders per target, All documents, soft delete, 30-day purge job, DOCX extraction, sniffing, scan hook, direct upload >10 MB, signed URLs), review states, advisor grant (Premium, assigned advisor only, audited), profile proposals (confirm before save); PDF/DOCX export; prompt-injection sanitiser.
- API in `api.ts` (all calls take `userId` first). Fake = in-memory service with synthetic neighbours + scripted offline writer (`testkit.ts`).
- UI: `src/app/(student)/documents/**` (overview, start, writing space) with server actions; builds under cacheComponents.
- Evals: `evals/documents` (36 cases, runs in `npm test`; `suite.ts` for WS-Q harness has `@ts-nocheck` until harness is merged).
- Tests: 32 service tests + 37 eval cases + parity test.

## Next
- Prisma `DocumentsRepo` (needs WS-A tables, see Asks); encrypted storage adapter (WS-L crypto); real virus scanner; swap `_components/ui.tsx` Button for WS-C's after merge; job schedule for `purgeDeleted` (Inngest, WS-J1/ops).

- Prisma `DocumentsRepo`: WS-A's tables are in claude/schema-v2-43b958 (34175e6): DocumentProject (meta Json, documentTypeId by slug, revisionAllowance, folderId, deletedAt), DocumentVersion (restoredFrom), DocumentFile, DocumentFolder, StoryEntry (unique userId+topic), ShareGrant, ProfileProposal, WritingTemplate, DocumentType; slot ledger is WS-L's. Map `repo.ts` after that branch merges.
- Scholarship edition reader: WS-A says WS-D/WS-E own the port; still unanswered. Advisor assignment: asked WS-J1 (`isAssigned` from admin).

## Blocked
- Nothing.

## Asks
- WS-N: make `doc.interview`/`doc.draft`/`doc.revise` JSON tasks with my `outputSchema` (`prompts.ts`); handlers exported as `DOCUMENT_TASK_HANDLERS`, registered by `registerDocumentAiHandlers()`. Add `transcript.parse` text-input variant (extracted text) besides vision.
- WS-0 (contracts): `ScholarshipSchema.funderMission`, `Program.courses[]` (named courses to cite; today only keywords), `DocumentRequirement.promptId` or `DocumentProject.promptId`, story bank/folder/file/review/grant shapes if others need them.
- WS-A: tables `document_project`(+meta), `document_version`, `document_file`, `document_folder`, `story_entry`, `share_grant`, `profile_proposal`, `writing_template`, `document_type`; soft-delete columns. Mapping = `DocumentsRepo` in `repo.ts`.
- WS-D/WS-A: a scholarship edition reader (`ScholarshipPort.getScholarshipEdition`).
- WS-F: `markDocumentReady(userId, target, docType)` (GuidesPort) to complete the plan step on export/upload.
- WS-B: `isAssigned(studentId, advisorId)` for advisor sharing.
- WS-I: link "Write with Uniplanr" with `documentStartHref(target, docType, promptId?)`.
- New deps: docx, pdf-lib, mammoth.

## Persistence + storage + composition (2026-12-22)
- `prisma-repo.ts`: `createPrismaRepo(db)` implements every `DocumentsRepo` method against schema v2 (projects, versions, files, folders, stories, share grants, proposals, templates, document types). Contract tests (`__tests__/repo-contract.test.ts`) run the same suite on the memory repo and on PGlite with both migrations applied.
- `supabase-storage.ts`: `createSupabaseStorage({url, serviceRoleKey, bucket})` over the Storage REST API (private bucket, signed download and upload URLs). The key is read from `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` in `configureDocuments` only. Tests inject `fetch`. Bucket `documents` (override `DOCUMENTS_BUCKET`) must exist and be private. The scanner stays a port (`VirusScanner`); no production scanner is wired yet.
- `configureDocuments(deps)`: accepts ModuleDeps (Prisma repo + UUID ids when `deps.db` is set; Supabase storage when the env vars are set) or a partial `{audit, scanner, ...}`. `getDataParticipant()` exported. `purgeDeleted(olderThan?)` returns a number for the purge job; `purgeDeletedCounts` gives the split.
- Mapping the schema forced: statuses `revising`/`checked` stored as `drafting` with the real value in `meta.status`; project folder/review/tone/length/interview/promptId/slotConsumed live in `meta`; proposals keep `{fileId, items, patch}` in `patch`; templates use `key` = template id, `archived` kept in `schema`.

## Asks (new)
- WS-A: `document_file` has no `project_id` or `is_ai_generated`. Interim: both are encoded in `storage_key` (`<user>/<project|->/<a|h>-<file>`, `file-key.ts`). Please add the columns; then the repo reads them directly.
- WS-R/WS-0: Supabase bucket `documents` (private) must be provisioned; encryption at rest is Supabase's, not envelope encryption (WS-L crypto not wired).
- WS-C: swap `_components/ui.tsx` Button to `@/components/ui/button` once WS-C is merged.
- Not verified: `next build` after the schema merge; nothing run against live Supabase.
