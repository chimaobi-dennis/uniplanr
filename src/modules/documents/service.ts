import { createHash, randomUUID } from "node:crypto";
import { AppError, ProfilePatchSchema } from "@/contracts";
import type { DocumentProject, DocumentTarget, DocumentVersion, Entitlements, UpgradeHint } from "@/contracts";
import type {
  ChecklistItem, DocumentCheckReport, DocumentsApi, DraftOptions, ProfileProposalView, ProjectView, ReviseOptions, StartInfo, UploadInput,
} from "./api";
import { buildContextBundle, inspectContext, type ContextBundle } from "./context";
import { acceptAiQuestions, baseQuestions, reusedAnswers } from "./interview";
import { getDocumentType, isWritableType } from "./doc-types";
import { checkFacts, checkConsistency, criterionCoverage, redactUnsupported } from "./facts";
import { draftWordTarget, effectiveWordLimit, limitStatus, trimToLimit } from "./limits";
import { PROMPT_VERSION, TranscriptOutputSchema, CheckOutputSchema, parseDraftOutput, parseInterviewOutput, type PromptPayload } from "./prompts";
import type { DocumentsDeps } from "./ports";
import { fileKey } from "./file-key";
import { targetKey, type ProfileProposal, type ProjectMeta, type ProjectRecord } from "./repo";
import { detectLanguage, findPlaceholders, splitParagraphs, wordCount } from "./text";
import { MIME_BY_KIND, extractDocxText, renderDocx, renderPdf, sniff } from "./export";
import { sanitiseUntrusted } from "./injection";
import type { Folder, ShareGrant, StoredFile, StoryEntry, UsageMeter } from "./types";

const TEN_MB = 10 * 1024 * 1024;
/** A direct upload that was started but never finished is dropped after this long (the signed URL itself lasts 2 hours). */
const STALE_PENDING_MS = 24 * 60 * 60_000;
/** Files that are still waiting for their bytes or their scan are not usable: never listed, counted, shared or downloadable. */
const usable = (f: StoredFile) => f.scan !== "pending" && f.scan !== "infected";
export const INTEGRITY_NOTICE =
  "This draft is a starting point. Edit it so it is truly yours: it must reflect your own experience, and anything in [brackets] needs your real details. Uniplanr never invents achievements, grades or references.";

export function createDocumentsService(deps: DocumentsDeps): DocumentsApi {
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? ((p: string) => `${p}_${randomUUID()}`);
  const cfg = { maxUploadBytes: 5 * TEN_MB, maxInlineUploadBytes: TEN_MB, retentionDays: 30, signedUrlTtlSeconds: 300, ...deps.config };
  const repo = deps.repo;
  /** Maps gateway errors (WS-N GatewayError codes) to app errors; everything else propagates unchanged. */
  const ai: DocumentsDeps["ai"] = {
    async run(task, input, ctx) {
      try { return await deps.ai.run(task, input, ctx); } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === "BUDGET_EXCEEDED") throw new AppError("budget_exhausted", "The AI budget for this period is used up. Your documents and templates stay available.");
        if (code === "NO_ROUTE" || code === "NO_HANDLER" || code === "UNKNOWN_TASK") throw new AppError("ai_disabled", "AI writing isn't configured yet. Ask the admin to set it up; your documents and templates stay available.");
        if (code === "AI_DISABLED") throw new AppError("ai_disabled", "AI writing is temporarily unavailable.", { retryable: true });
        if (code === "ALL_MODELS_FAILED" || code === "NO_AVAILABLE_MODEL") throw new AppError("provider_unavailable", "The writing assistant is unavailable. Please try again shortly.", { retryable: true });
        throw e;
      }
    },
  };

  // ───────── helpers
  async function own(userId: string, projectId: string, opts: { allowDeleted?: boolean } = {}): Promise<ProjectRecord> {
    const rec = await repo.getProject(projectId);
    if (!rec || rec.project.userId !== userId || (rec.meta.deletedAt && !opts.allowDeleted)) throw new AppError("not_found", "Document not found");
    return rec;
  }
  async function ownFile(userId: string, fileId: string, allowDeleted = false): Promise<StoredFile> {
    const f = await repo.getFile(fileId);
    if (!f || f.userId !== userId || (f.deletedAt && !allowDeleted)) throw new AppError("not_found", "File not found");
    return f;
  }
  const upgradeFor = (e: Entitlements, message: string): UpgradeHint => ({ feature: "ai_documents", requiredPlan: e.plan === "free" ? "pro" : "premium", message });
  const aiCtx = (userId: string, e: Entitlements) => ({ userId, plan: (deps.planOf ? deps.planOf(e) : e.plan) });
  const touch = async (rec: ProjectRecord, patch: Partial<DocumentProject> = {}, meta: Partial<ProjectMeta> = {}) => {
    rec.project = { ...rec.project, ...patch, updatedAt: now() };
    rec.meta = { ...rec.meta, ...meta };
    await repo.saveProject(rec);
  };
  async function targetTitle(target: DocumentTarget, userId: string): Promise<string> {
    if (target.type === "program_edition") { const v = await deps.catalog.getEdition(target.id); return v ? `${v.program.name}, ${v.university.name}` : "Programme"; }
    const s = await deps.scholarships.getScholarshipEdition(target.id, userId); return s ? s.scholarship.name : "Scholarship";
  }
  async function ensureFolder(userId: string, target: DocumentTarget): Promise<Folder> {
    const existing = (await repo.listFolders(userId)).find((f) => f.target && targetKey(f.target) === targetKey(target));
    if (existing) return existing;
    const f: Folder = { id: newId("fld"), userId, target, name: await targetTitle(target, userId), createdAt: now() };
    await repo.saveFolder(f);
    return f;
  }
  async function currentVersion(rec: ProjectRecord) {
    return rec.project.currentVersionId ? repo.getVersion(rec.project.currentVersionId) : null;
  }
  async function addVersion(rec: ProjectRecord, body: string, by: DocumentVersion["createdBy"], status?: DocumentProject["status"]): Promise<DocumentVersion> {
    const list = await repo.listVersions(rec.project.id);
    const v: DocumentVersion = { id: newId("ver"), projectId: rec.project.id, number: (list.at(-1)?.number ?? 0) + 1, body, wordCount: wordCount(body), createdBy: by, createdAt: now() };
    await repo.addVersion(v);
    await touch(rec, { currentVersionId: v.id, ...(status ? { status } : {}), ...(by === "ai" ? { isAiGenerated: true } : {}) }, { language: detectLanguage(body) ?? rec.meta.language });
    return v;
  }
  const aiBlocked = (b: Pick<ContextBundle, "aiPolicy">) => b.aiPolicy.level === "forbidden";

  function payload(rec: ProjectRecord, b: ContextBundle, extra: Partial<PromptPayload> = {}): PromptPayload {
    const req = b.context.requirement;
    return {
      docType: rec.project.docType, docTypeName: getDocumentType(rec.project.docType)?.name ?? rec.project.docType,
      language: req.language ?? "English", tone: rec.meta.tone, length: rec.meta.length, wordTarget: draftWordTarget(req),
      wordLimit: effectiveWordLimit(req), pageLimit: req.pageLimit, bundle: b,
      answers: rec.meta.interview.answers.map((a) => ({ question: a.question, answer: a.answer })), ...extra,
    };
  }

  async function assertCanUseAi(rec: ProjectRecord, b: ContextBundle, e: Entitlements, estimateMicroUsd = 40_000) {
    if (aiBlocked(b)) throw new AppError("ai_disabled", "This university does not allow AI assistance for this document. You can still use the template and write it yourself.");
    if (b.aiPolicy.level === "restricted" && !rec.meta.acknowledgedAiPolicy) throw new AppError("validation_failed", "Read and acknowledge the university's AI-assistance rule before using AI.");
    const budget = await deps.billing.checkBudget(rec.project.userId, estimateMicroUsd);
    if (!budget.allowed) {
      throw new AppError("budget_exhausted", "The AI budget for this period is used up. Your documents and templates stay available.", {
        upgrade: budget.upgradeOffer ? { feature: "ai_documents", ...budget.upgradeOffer } : upgradeFor(e, "Upgrade for more AI writing."),
      });
    }
  }

  /** Turns a model output into a body that complies with the limit and carries no unsupported facts. */
  async function finalise(rec: ProjectRecord, b: ContextBundle, e: Entitlements, raw: { body: string; citations: string[] }): Promise<{ body: string; repairs: string[] }> {
    const req = b.context.requirement; const repairs: string[] = [];
    let body = raw.body.trim();
    if (!limitStatus(body, req).within) {
      try {
        const lim = effectiveWordLimit(req)!;
        const r = await ai.run("doc.revise", buildShortenPayload(rec, b, body, lim), aiCtx(rec.project.userId, e));
        const p = parseDraftOutput(r.output); if (p.body.trim()) body = p.body.trim();
      } catch { /* deterministic trim below */ }
      if (!limitStatus(body, req).within) { body = trimToLimit(body, req); repairs.push("Trimmed to fit the limit."); }
    }
    const known = await deps.catalog.listKnownNames();
    for (let pass = 0; pass < 2; pass++) {
      const f = checkFacts(body, raw.citations, b, known);
      const bad = [...f.unverifiedProgramFacts.filter((x) => !raw.citations.includes(x) || true), ...f.unsupportedPersonalClaims];
      if (!bad.length) break;
      const r = redactUnsupported(body, bad);
      if (!r.redacted) break;
      body = r.body; repairs.push(`Replaced ${r.redacted} sentence(s) containing facts that could not be verified.`);
    }
    return { body, repairs };
  }
  const buildShortenPayload = (rec: ProjectRecord, b: ContextBundle, body: string, lim: number) =>
    ({ ...payload(rec, b, { currentBody: body, instruction: `Shorten to at most ${Math.floor(lim * 0.92)} words. Keep every fact. Do not add anything.` }) });

  // ───────── usage
  async function usage(userId: string, projectId?: string): Promise<UsageMeter> {
    const e = await deps.billing.getEntitlements(userId);
    let revisionsUsed = 0;
    if (projectId) revisionsUsed = (await own(userId, projectId)).project.revisionsUsed;
    const out = e.documents.remaining === 0;
    return {
      plan: e.plan, documentsLimit: e.documents.limit, documentsUsed: e.documents.used, documentsRemaining: e.documents.remaining,
      revisionsPerDocument: e.documents.revisionsPerDocument, revisionsUsed, revisionsRemaining: Math.max(0, e.documents.revisionsPerDocument - revisionsUsed),
      resetsAt: e.documents.resetsAt,
      upgradeOffer: out ? upgradeFor(e, e.plan === "free" ? "You have used your starter document. Pro includes more AI-written documents; your existing documents and templates stay yours." : "You have used this period's documents.") : null,
    };
  }

  // ───────── lifecycle
  async function requirementFor(userId: string, target: DocumentTarget, docType: string, promptId?: string) {
    const stub: ProjectRecord = { project: { id: "_", userId, target, docType, status: "interview", revisionsUsed: 0, currentVersionId: null, isAiGenerated: false, createdAt: now(), updatedAt: now() }, meta: newMeta({ promptId }) };
    return buildContextBundle(deps, stub);
  }
  const newMeta = (o: Partial<ProjectMeta> = {}): ProjectMeta => ({
    slotConsumed: false, acknowledgedAiPolicy: false, tone: "formal", length: "same", interview: { questions: [], answers: [], done: false },
    folderId: null, review: null, reviewReason: null, deletedAt: null, ...o,
  });

  const api: DocumentsApi = {
    async getStartInfo(userId, target, docType, opts) {
      const b = await requirementFor(userId, target, docType, opts?.promptId);
      const existing = await repo.findProject(userId, targetKey(target), docType, opts?.promptId);
      const level = b.aiPolicy.level;
      const info: StartInfo = {
        requirement: b.context.requirement,
        aiPolicy: { level, note: b.aiPolicy.note, mustAcknowledge: level === "restricted", aiBlocked: level === "forbidden" },
        usage: await usage(userId), existingProjectId: existing?.project.id ?? null,
        templates: await repo.listTemplates({ docType, status: "published" }), integrityNotice: INTEGRITY_NOTICE,
      };
      return info;
    },

    async startDocument(userId, target, docType, opts) {
      if (!getDocumentType(docType) || !isWritableType(docType)) throw new AppError("validation_failed", `${docType} cannot be written with Uniplanr; upload it instead.`);
      const existing = await repo.findProject(userId, targetKey(target), docType, opts?.promptId);
      if (existing) {
        if (opts?.acknowledgedAiPolicy && !existing.meta.acknowledgedAiPolicy) await touch(existing, {}, { acknowledgedAiPolicy: true });
        return existing.project;
      }
      const b = await requirementFor(userId, target, docType, opts?.promptId); // also validates the target exists
      const folder = await ensureFolder(userId, target);
      const t = now();
      const rec: ProjectRecord = {
        project: { id: newId("doc"), userId, target, docType, status: "interview", revisionsUsed: 0, currentVersionId: null, isAiGenerated: false, createdAt: t, updatedAt: t, ...(opts?.promptId ? { promptId: opts.promptId } : {}), ...(opts?.appliedProgramEditionId ? { appliedProgramEditionId: opts.appliedProgramEditionId } : {}) },
        meta: newMeta({ promptId: opts?.promptId, folderId: folder.id, acknowledgedAiPolicy: opts?.acknowledgedAiPolicy ?? b.aiPolicy.level !== "restricted" }),
      };
      await repo.saveProject(rec); // NO slot consumed here
      return rec.project;
    },

    async getProject(userId, projectId) {
      const rec = await own(userId, projectId);
      const b = await buildContextBundle(deps, rec);
      return { project: rec.project, folderId: rec.meta.folderId, tone: rec.meta.tone, length: rec.meta.length, aiBlocked: aiBlocked(b), slotConsumed: rec.meta.slotConsumed, title: `${getDocumentType(rec.project.docType)?.name ?? rec.project.docType}: ${b.context.targetFacts.name}`, deletedAt: rec.meta.deletedAt } satisfies ProjectView;
    },
    async listProjects(userId) { return (await repo.listProjects(userId)).map((r) => r.project); },

    async checklist(userId, target) {
      let reqs: { type: string; required: boolean; wordLimit?: number; pageLimit?: number; promptId?: string }[] = [];
      if (target.type === "program_edition") {
        const v = await deps.catalog.getEdition(target.id); if (!v) throw new AppError("not_found", "Programme not found");
        reqs = v.edition.requirements.documents.map((d) => ({ type: d.type, required: d.required, wordLimit: d.wordLimit, pageLimit: d.pageLimit }));
      } else {
        const s = await deps.scholarships.getScholarshipEdition(target.id, userId); if (!s) throw new AppError("not_found", "Scholarship not found");
        const r = s.edition.requirements;
        reqs = r.documents.filter((d) => !(d.type === "scholarship_essay" && r.essayPrompts.length)).map((d) => ({ type: d.type, required: d.required, wordLimit: d.wordLimit, pageLimit: d.pageLimit }));
        for (const p of r.essayPrompts) reqs.push({ type: "scholarship_essay", required: true, wordLimit: p.wordLimit, promptId: p.id });
      }
      const projects = await repo.listProjects(userId); const files = (await repo.listFiles(userId)).filter(usable);
      const folder = (await repo.listFolders(userId)).find((f) => f.target && targetKey(f.target) === targetKey(target));
      return reqs.map((r): ChecklistItem => {
        const p = projects.find((x) => targetKey(x.project.target) === targetKey(target) && x.project.docType === r.type && (r.promptId === undefined || x.meta.promptId === r.promptId));
        const upload = folder ? files.find((x) => x.folderId === folder.id && x.docType === r.type && !x.projectId) : undefined;
        const status: ChecklistItem["status"] = p?.project.status === "ready" ? "ready" : upload ? "uploaded" : p?.project.currentVersionId ? "drafting" : "missing";
        return { type: r.type, name: getDocumentType(r.type)?.name ?? r.type, required: r.required, wordLimit: r.wordLimit, pageLimit: r.pageLimit, writable: isWritableType(r.type), status, projectId: p?.project.id ?? null, fileId: upload?.id ?? null, promptId: r.promptId };
      });
    },

    async buildContext(userId, projectId) { return (await buildContextBundle(deps, await own(userId, projectId))).context; },
    async inspectContext(userId, projectId) { return inspectContext(await buildContextBundle(deps, await own(userId, projectId))); },

    // ───────── interview
    async interview(userId, projectId, answers) {
      const rec = await own(userId, projectId);
      const stories = await repo.listStories(userId);
      let reused: string[] = [];
      if (!rec.meta.interview.questions.length) {
        let qs = baseQuestions(rec.project.docType);
        try {
          const b = await buildContextBundle(deps, rec);
          const e = await deps.billing.getEntitlements(userId);
          if (!aiBlocked(b) && (await deps.billing.checkBudget(userId, 5_000)).allowed) {
            const r = await ai.run("doc.interview", { docTypeName: getDocumentType(rec.project.docType)?.name ?? rec.project.docType, bundle: b, answers: [] }, aiCtx(userId, e));
            qs = acceptAiQuestions(parseInterviewOutput(r.output)) ?? qs;
          }
        } catch { /* fall back to the bank */ }
        const pre = reusedAnswers(qs, stories);
        reused = Object.keys(pre);
        rec.meta.interview = { questions: qs, answers: qs.filter((q) => pre[q.id]).map((q) => ({ questionId: q.id, question: q.text, answer: pre[q.id]! })), done: false };
      } else reused = rec.meta.interview.answers.filter((a) => stories.some((s) => s.text === a.answer)).map((a) => a.questionId);
      for (const a of answers ?? []) {
        const q = rec.meta.interview.questions.find((x) => x.id === a.questionId); if (!q) continue;
        const text = a.answer.trim().slice(0, 4000);
        rec.meta.interview.answers = rec.meta.interview.answers.filter((x) => x.questionId !== q.id);
        if (text) { rec.meta.interview.answers.push({ questionId: q.id, question: q.text, answer: text }); await api.saveStory(userId, q.topic, text).catch(() => undefined); reused = reused.filter((r) => r !== q.id); }
      }
      const answered = rec.meta.interview.answers.filter((a) => a.answer.trim()).length;
      rec.meta.interview.done = answered >= Math.min(3, rec.meta.interview.questions.length);
      await touch(rec, rec.project.status === "interview" && rec.meta.interview.done ? { status: "outline" } : {}, { interview: rec.meta.interview });
      return { ...rec.meta.interview, reused };
    },
    async listStories(userId) { return repo.listStories(userId); },
    async saveStory(userId, topic, text) {
      const existing = (await repo.listStories(userId)).find((s) => s.topic === topic);
      const s: StoryEntry = existing ? { ...existing, text, updatedAt: now() } : { id: newId("story"), userId, topic, text, createdAt: now(), updatedAt: now() };
      await repo.upsertStory(s); return s;
    },
    async deleteStory(userId, id) { await repo.deleteStory(userId, id); },

    // ───────── writing
    async draft(userId, projectId, opts) {
      const rec = await own(userId, projectId);
      if (opts?.tone || opts?.length) await touch(rec, {}, { tone: opts.tone ?? rec.meta.tone, length: opts.length ?? rec.meta.length });
      const b = await buildContextBundle(deps, rec);
      const e = await deps.billing.getEntitlements(userId);
      const hadAi = (await repo.listVersions(projectId)).some((v) => v.createdBy === "ai");
      if (hadAi && rec.project.revisionsUsed >= e.documents.revisionsPerDocument) {
        throw new AppError("entitlement_required", "You have used all revisions for this document.", { upgrade: upgradeFor(e, "Upgrade for more revisions per document.") });
      }
      await assertCanUseAi(rec, b, e);
      if (!rec.meta.slotConsumed) {
        const slot = await deps.billing.consumeDocumentSlot({ userId, target: rec.project.target, docType: rec.project.docType });
        if (!slot.ok) throw new AppError("entitlement_required", "You have no AI document slots left. Your existing documents and templates stay available.", { upgrade: upgradeFor(e, "Upgrade to write more documents with Uniplanr.") });
        await touch(rec, {}, { slotConsumed: true });
      }
      const r = await ai.run("doc.draft", payload(rec, b), aiCtx(userId, e));
      const { body } = await finalise(rec, b, e, parseDraftOutput(r.output));
      await touch(rec, hadAi ? { revisionsUsed: rec.project.revisionsUsed + 1 } : {}, { contextVersion: b.context.version });
      return addVersion(rec, body, "ai", "drafting");
    },

    async revise(userId, projectId, instruction, opts) {
      const rec = await own(userId, projectId);
      const cur = await currentVersion(rec);
      if (!cur) throw new AppError("validation_failed", "Write or generate a first draft before revising.");
      if (opts?.tone || opts?.length) await touch(rec, {}, { tone: opts.tone ?? rec.meta.tone, length: opts.length ?? rec.meta.length });
      const b = await buildContextBundle(deps, rec);
      const e = await deps.billing.getEntitlements(userId);
      if (rec.project.revisionsUsed >= e.documents.revisionsPerDocument) {
        throw new AppError("entitlement_required", "You have used all revisions for this document.", { upgrade: upgradeFor(e, "Upgrade for more revisions per document.") });
      }
      await assertCanUseAi(rec, b, e, 25_000);
      const paras = splitParagraphs(cur.body);
      const idx = opts?.paragraphIndex;
      if (idx !== undefined && (idx < 0 || idx >= paras.length)) throw new AppError("validation_failed", "Paragraph not found");
      const r = await ai.run("doc.revise", payload(rec, b, { currentBody: cur.body, instruction, paragraph: idx !== undefined ? { index: idx, text: paras[idx]! } : undefined }), aiCtx(userId, e));
      const out = parseDraftOutput(r.output);
      let body = out.body.trim();
      if (idx !== undefined) { const copy = [...paras]; copy[idx] = body; body = copy.join("\n\n"); }
      const fin = await finalise(rec, b, e, { body, citations: out.citations });
      await touch(rec, { revisionsUsed: rec.project.revisionsUsed + 1 });
      return addVersion(rec, fin.body, "ai", "revising");
    },

    async saveEdit(userId, projectId, body) {
      const rec = await own(userId, projectId); // never needs a slot, budget or revision
      const cur = await currentVersion(rec);
      if (cur && cur.body === body) return cur;
      return addVersion(rec, body, "student", rec.project.status === "ready" ? "drafting" : rec.project.status === "interview" || rec.project.status === "outline" ? "drafting" : rec.project.status);
    },
    async restoreVersion(userId, projectId, versionId) {
      const rec = await own(userId, projectId);
      const v = await repo.getVersion(versionId);
      if (!v || v.projectId !== projectId) throw new AppError("not_found", "Version not found");
      return addVersion(rec, v.body, "student"); // history is never rewritten: restoring creates a new version
    },
    async listVersions(userId, projectId) { await own(userId, projectId); return repo.listVersions(projectId); },
    async limitStatus(userId, projectId, body) {
      const rec = await own(userId, projectId);
      const req = (await buildContextBundle(deps, rec)).context.requirement;
      return limitStatus(body ?? (await currentVersion(rec))?.body ?? "", req);
    },

    async check(userId, projectId) {
      const rec = await own(userId, projectId);
      const cur = await currentVersion(rec);
      const body = cur?.body ?? "";
      const b = await buildContextBundle(deps, rec);
      const lim = limitStatus(body, b.context.requirement);
      const known = await deps.catalog.listKnownNames();
      const f = checkFacts(body, [], b, known);
      let criteria = criterionCoverage(body, b.context.targetFacts.selectionCriteria);
      if (criteria.length && body) {
        try {
          const e = await deps.billing.getEntitlements(userId);
          if (!aiBlocked(b) && (await deps.billing.checkBudget(userId, 8_000)).allowed) {
            const r = await ai.run("doc.check", { body, criteria: criteria.map((c) => c.criterion) }, aiCtx(userId, e));
            const parsed = CheckOutputSchema.safeParse(r.output);
            if (parsed.success) criteria = criteria.map((c) => { const j = parsed.data.criteria.find((x) => x.criterion === c.criterion); return j ? { criterion: c.criterion, addressed: c.addressed && j.addressed, note: j.note ?? c.note } : c; });
          }
        } catch { /* deterministic baseline stands */ }
      }
      const placeholders = findPlaceholders(body);
      const consistency = checkConsistency(body, b.otherDocuments.map((o) => ({ label: o.docType.toUpperCase(), excerpt: o.excerpt })));
      const injectionFlags = b.otherDocuments.flatMap((o) => o.flags);
      const readyToExport = !!body && lim.within && !placeholders.length && !f.unverifiedProgramFacts.length && !f.unsupportedPersonalClaims.length;
      if (readyToExport && rec.project.status !== "ready") await touch(rec, { status: "checked" });
      return {
        withinLimit: lim.within, wordCount: lim.words, unverifiedProgramFacts: f.unverifiedProgramFacts, placeholders, criteria,
        limit: lim, unsupportedPersonalClaims: f.unsupportedPersonalClaims, consistency, injectionFlags, readyToExport,
      } satisfies DocumentCheckReport;
    },

    async exportDocument(userId, projectId, format) {
      const rec = await own(userId, projectId);
      const cur = await currentVersion(rec);
      if (!cur || !cur.body.trim()) throw new AppError("validation_failed", "There is nothing to export yet.");
      const report = await api.check(userId, projectId);
      const warnings: string[] = [];
      if (report.placeholders.length) warnings.push(`${report.placeholders.length} placeholder(s) still need your details.`);
      if (!report.withinLimit) warnings.push("The document is over the limit.");
      if (report.unverifiedProgramFacts.length) warnings.push("Some programme facts could not be verified.");
      if (report.unsupportedPersonalClaims.length) warnings.push("Some personal details are not in your profile or answers.");
      const title = `${getDocumentType(rec.project.docType)?.name ?? rec.project.docType} - ${await targetTitle(rec.project.target, userId)}`;
      const bytes = format === "pdf" ? await renderPdf({ title, body: cur.body }) : await renderDocx({ title, body: cur.body });
      const folder = rec.meta.folderId ? { id: rec.meta.folderId } : await ensureFolder(userId, rec.project.target);
      const id = newId("file");
      const file: StoredFile = {
        id, userId, folderId: folder.id, projectId, docType: rec.project.docType, name: `${title}.${format}`, mime: MIME_BY_KIND[format === "pdf" ? "pdf" : "docx"]!,
        sizeBytes: bytes.length, storageKey: fileKey(userId, id, projectId, rec.project.isAiGenerated), contentHash: createHash("sha256").update(bytes).digest("hex"), language: detectLanguage(cur.body),
        wordCount: cur.wordCount, isAiGenerated: rec.project.isAiGenerated, scan: "clean", review: "uploaded", reviewReason: null, extractedText: cur.body, deletedAt: null, createdAt: now(),
      };
      await deps.storage.put(file.storageKey, bytes, file.mime);
      await repo.saveFile(file);
      const markedReady = report.readyToExport;
      if (markedReady) { await touch(rec, { status: "ready" }); await deps.guides?.markDocumentReady?.(userId, rec.project.target, rec.project.docType); }
      const url = await deps.storage.signedDownloadUrl(file.storageKey, { ttlSeconds: cfg.signedUrlTtlSeconds, filename: file.name });
      return { url, fileId: id, markedReady, warnings };
    },

    usage,

    // ───────── store
    async uploadFile(userId, input) { return storeUpload(userId, input); },
    async createDirectUpload(userId, input) {
      // Asked of the storage adapter, not guessed from the URL: the in-memory store has no address a browser could upload to.
      if (!deps.storage.supportsDirectUpload) throw new AppError("provider_unavailable", "Large files can't be uploaded yet: file storage isn't set up for direct uploads on this site. Compress the file or export a smaller PDF, then try again.");
      if (!Number.isInteger(input.sizeBytes) || input.sizeBytes <= 0) throw new AppError("validation_failed", "Choose a file to upload.");
      if (input.sizeBytes > cfg.maxUploadBytes) throw new AppError("validation_failed", `That file is over ${mb(cfg.maxUploadBytes)} MB. Compress it or export a smaller PDF, then try again.`);
      if (!Object.values(MIME_BY_KIND).includes(input.mime)) throw new AppError("validation_failed", "Unsupported file type. Upload a PDF, DOCX, PNG or JPEG.");
      assertUploadable(input.docType);
      // Abandoned attempts by this user (the daily purge does the same for everyone).
      for (const old of await repo.listFiles(userId, { includeDeleted: true })) {
        if (old.scan === "pending" && Date.parse(old.createdAt) <= Date.parse(now()) - STALE_PENDING_MS) await dropFile(old);
      }
      const id = newId("file");
      const folder = input.target ? await ensureFolder(userId, input.target) : null;
      const f: StoredFile = {
        id, userId, folderId: folder?.id ?? null, projectId: null, docType: input.docType, name: safeName(input.name), mime: input.mime, sizeBytes: input.sizeBytes, storageKey: fileKey(userId, id, null, false),
        contentHash: "", language: null, wordCount: null, isAiGenerated: false, scan: "pending", review: "uploaded", reviewReason: null, extractedText: null, deletedAt: null, createdAt: now(),
      };
      await repo.saveFile(f);
      const uploadUrl = await deps.storage.signedUploadUrl(f.storageKey, { ttlSeconds: 900, mime: input.mime, maxBytes: Math.min(input.sizeBytes, cfg.maxUploadBytes) });
      return { fileId: id, uploadUrl, expiresInSeconds: 900 };
    },
    async completeDirectUpload(userId, fileId) {
      const f = await ownFile(userId, fileId);
      if (f.scan !== "pending") return f;
      const tooLarge = async () => { await dropFile(f); return new AppError("validation_failed", `That file is over ${mb(cfg.maxUploadBytes)} MB and was not saved.`); };
      // Size first, from storage metadata where the adapter has it, so an oversized object is never pulled into memory.
      const stored = await deps.storage.sizeOf?.(f.storageKey);
      if (stored != null && stored > cfg.maxUploadBytes) throw await tooLarge();
      const bytes = await deps.storage.get(f.storageKey);
      if (!bytes) throw new AppError("validation_failed", "The upload did not arrive. Please try again.");
      if (bytes.length > cfg.maxUploadBytes) throw await tooLarge();
      // The plan step to mark comes from the folder chosen when the upload was created (server-side record), never from the browser.
      const target = f.folderId ? (await repo.listFolders(userId)).find((x) => x.id === f.folderId)?.target ?? undefined : undefined;
      return finishUpload(f, bytes, target);
    },
    async abandonDirectUpload(userId, fileId) {
      const f = await repo.getFile(fileId);
      if (f && f.userId === userId && f.scan === "pending") await dropFile(f);
    },
    async listFiles(userId, filter) { return (await repo.listFiles(userId)).filter((f) => usable(f) && (!filter?.folderId || f.folderId === filter.folderId)); },
    async listFolders(userId) {
      const files = (await repo.listFiles(userId)).filter(usable); const projects = await repo.listProjects(userId);
      return (await repo.listFolders(userId)).map((f) => ({ ...f, count: files.filter((x) => x.folderId === f.id).length + projects.filter((p) => p.meta.folderId === f.id).length }));
    },
    async downloadUrl(userId, fileId) {
      const f = await ownFile(userId, fileId);
      if (f.scan !== "clean" && f.scan !== "skipped") throw new AppError("forbidden", "This file has not passed the security scan.");
      return deps.storage.signedDownloadUrl(f.storageKey, { ttlSeconds: cfg.signedUrlTtlSeconds, filename: f.name });
    },
    async deleteProject(userId, projectId) {
      const rec = await own(userId, projectId);
      await touch(rec, { status: "archived" }, { deletedAt: now() });
      for (const g of await repo.listGrants({ ownerId: userId })) if (g.projectId === projectId && !g.revokedAt) await repo.saveGrant({ ...g, revokedAt: now() });
    },
    async restoreProject(userId, projectId) {
      const rec = await own(userId, projectId, { allowDeleted: true });
      if (!rec.meta.deletedAt) return;
      await touch(rec, { status: rec.project.currentVersionId ? "drafting" : "interview" }, { deletedAt: null });
    },
    async deleteFile(userId, fileId) {
      const f = await ownFile(userId, fileId);
      await repo.saveFile({ ...f, deletedAt: now() });
      for (const g of await repo.listGrants({ ownerId: userId })) if (g.fileId === fileId && !g.revokedAt) await repo.saveGrant({ ...g, revokedAt: now() });
    },
    async restoreFile(userId, fileId) { const f = await ownFile(userId, fileId, true); await repo.saveFile({ ...f, deletedAt: null }); },

    async purgeDeleted(olderThan) { const r = await api.purgeDeletedCounts(olderThan); return r.projects + r.files; },
    async purgeDeletedCounts(olderThan) {
      const cutoff = (olderThan ?? new Date(Date.parse(now()) - cfg.retentionDays * 86_400_000)).toISOString();
      const due = await repo.listSoftDeleted(cutoff);
      let projects = 0; let files = 0;
      for (const r of due.projects) {
        for (const f of await repo.listFiles(r.project.userId, { includeDeleted: true })) {
          if (f.projectId === r.project.id) { await deps.storage.delete(f.storageKey); await repo.hardDeleteFile(f.id); files++; }
        }
        await repo.hardDeleteProject(r.project.id); projects++;
      }
      for (const f of due.files) {
        if (!(await repo.getFile(f.id))) continue;
        await deps.storage.delete(f.storageKey); await repo.hardDeleteFile(f.id); files++;
      }
      // Direct uploads that were started and never completed: remove the record and whatever reached storage.
      for (const f of await repo.listStalePending(new Date(Date.parse(now()) - STALE_PENDING_MS).toISOString())) {
        if (!(await repo.getFile(f.id))) continue;
        await dropFile(f); files++;
      }
      return { projects, files };
    },
    async deleteAllForUser(userId) {
      for (const f of await repo.listFiles(userId, { includeDeleted: true })) { await deps.storage.delete(f.storageKey); await repo.hardDeleteFile(f.id); }
      for (const p of await repo.listProjects(userId, { includeDeleted: true })) await repo.hardDeleteProject(p.project.id);
      await repo.deleteUserData(userId);
    },

    // ───────── sharing
    async grantAdvisorAccess(userId, advisorId, subject) {
      if (!!subject.projectId === !!subject.fileId) throw new AppError("validation_failed", "Share exactly one document.");
      const e = await deps.billing.getEntitlements(userId);
      if (!e.features.documentReview) throw new AppError("entitlement_required", "Document review by an advisor is part of Premium.", { upgrade: { feature: "document_review", requiredPlan: "premium", message: "Premium includes advisor document review." } });
      if (!(await deps.advisors.isAssigned(userId, advisorId))) throw new AppError("forbidden", "You can only share with your assigned advisor.");
      if (subject.projectId) await own(userId, subject.projectId);
      else if (!usable(await ownFile(userId, subject.fileId!))) throw new AppError("not_found", "File not found");
      const existing = (await repo.listGrants({ ownerId: userId })).find((g) => g.advisorId === advisorId && !g.revokedAt && g.projectId === (subject.projectId ?? null) && g.fileId === (subject.fileId ?? null));
      if (existing) return existing;
      const g: ShareGrant = { id: newId("grant"), ownerId: userId, advisorId, projectId: subject.projectId ?? null, fileId: subject.fileId ?? null, grantedAt: now(), revokedAt: null };
      await repo.saveGrant(g);
      await deps.audit?.record({ actor: userId, action: "documents.grant", target: g.id, at: now() });
      if (subject.projectId) { const rec = await own(userId, subject.projectId); await touch(rec, {}, { review: "in_review" }); }
      return g;
    },
    async revokeGrant(userId, grantId) {
      const g = (await repo.listGrants({ ownerId: userId })).find((x) => x.id === grantId);
      if (!g) throw new AppError("not_found", "Grant not found");
      await repo.saveGrant({ ...g, revokedAt: g.revokedAt ?? now() });
      await deps.audit?.record({ actor: userId, action: "documents.revoke", target: g.id, at: now() });
    },
    async listGrants(userId) { return repo.listGrants({ ownerId: userId }); },
    async advisorList(advisorId) {
      const out = [];
      for (const g of (await repo.listGrants({ advisorId })).filter((x) => !x.revokedAt)) {
        if (g.projectId) { const r = await repo.getProject(g.projectId); if (r && !r.meta.deletedAt) out.push({ grant: g, title: r.project.docType, docType: r.project.docType, review: r.meta.review }); }
        else if (g.fileId) { const f = await repo.getFile(g.fileId); if (f && !f.deletedAt && usable(f)) out.push({ grant: g, title: f.name, docType: f.docType, review: f.review }); }
      }
      return out;
    },
    async advisorRead(advisorId, grantId) {
      const g = await activeGrant(advisorId, grantId);
      await deps.audit?.record({ actor: advisorId, action: "documents.advisor_read", target: g.id, at: now() });
      if (g.projectId) {
        const r = (await repo.getProject(g.projectId))!; const v = await currentVersion(r);
        return { title: r.project.docType, body: v?.body ?? "", versionId: v?.id ?? null, fileUrl: null, review: r.meta.review };
      }
      const f = (await repo.getFile(g.fileId!))!;
      if (!usable(f)) throw new AppError("forbidden", "This file has not passed the security scan.");
      return { title: f.name, body: f.extractedText ?? "", versionId: null, fileUrl: await deps.storage.signedDownloadUrl(f.storageKey, { ttlSeconds: 300, filename: f.name }), review: f.review };
    },
    async advisorSetReview(advisorId, grantId, state, reason) {
      const g = await activeGrant(advisorId, grantId);
      if (state === "needs_changes" && !reason?.trim()) throw new AppError("validation_failed", "Say what needs to change.");
      if (g.projectId) { const r = (await repo.getProject(g.projectId))!; await touch(r, {}, { review: state, reviewReason: state === "needs_changes" ? reason!.trim() : null }); }
      else { const f = (await repo.getFile(g.fileId!))!; await repo.saveFile({ ...f, review: state, reviewReason: state === "needs_changes" ? reason!.trim() : null }); }
      await deps.audit?.record({ actor: advisorId, action: `documents.review.${state}`, target: g.id, reason, at: now() });
    },

    // ───────── import
    async proposeProfileFromUpload(userId, fileId) {
      const f = await ownFile(userId, fileId);
      if (!f.extractedText) return null;
      const e = await deps.billing.getEntitlements(userId);
      if (!(await deps.billing.checkBudget(userId, 20_000)).allowed) throw new AppError("budget_exhausted", "AI budget used up.");
      const r = await ai.run("transcript.parse", { text: f.extractedText }, aiCtx(userId, e));
      const parsed = TranscriptOutputSchema.safeParse(r.output);
      if (!parsed.success) return null;
      const items: ProfileProposal["items"] = [];
      for (const it of parsed.data.items) {
        if (!/^(academic\.(highestDegree\.(level|field|institution|completionYear)|grade|coursework|languageTests|workExperience))$/.test(it.path)) continue;
        if (!it.quote || !f.extractedText.toLowerCase().includes(it.quote.toLowerCase().slice(0, 80))) continue; // must be literally in the file
        items.push({ path: it.path, value: it.value, quote: it.quote });
      }
      const patch = toPatch(items);
      if (!items.length) return null;
      const p: ProfileProposal = { id: newId("prop"), userId, fileId, patch, items, status: "pending", createdAt: now() };
      await repo.saveProposal(p);
      return { id: p.id, fileId, items, patch, status: p.status } satisfies ProfileProposalView;
    },
    async confirmProfileProposal(userId, proposalId, acceptPaths) {
      const p = await repo.getProposal(proposalId);
      if (!p || p.userId !== userId || p.status !== "pending") throw new AppError("not_found", "Proposal not found");
      const items = p.items.filter((i) => acceptPaths.includes(i.path));
      if (items.length) await deps.profiles.updateProfile(userId, toPatch(items)); // only after explicit confirmation
      await repo.saveProposal({ ...p, status: "confirmed" });
    },
    async dismissProfileProposal(userId, proposalId) {
      const p = await repo.getProposal(proposalId);
      if (!p || p.userId !== userId) throw new AppError("not_found", "Proposal not found");
      await repo.saveProposal({ ...p, status: "dismissed" });
    },

    // ───────── catalogue + templates
    async listDocumentTypes() { return repo.listDocumentTypes(); },
    async saveDocumentType(actorId, t) { await repo.saveDocumentType(t); await deps.audit?.record({ actor: actorId, action: "documents.type.save", target: t.key, at: now() }); },
    async listTemplates(docType) { return repo.listTemplates({ docType, status: "published" }); },
    async saveTemplate(actorId, t) {
      const prev = (await repo.listTemplates({ docType: t.docType })).find((x) => x.id === t.id);
      const saved = { ...t, version: prev ? prev.version + 1 : 1 };
      await repo.saveTemplate(saved); await deps.audit?.record({ actor: actorId, action: "documents.template.save", target: t.id, at: now() });
      return saved;
    },
  };

  // ───────── internals
  async function activeGrant(advisorId: string, grantId: string) {
    const g = (await repo.listGrants({ advisorId })).find((x) => x.id === grantId);
    if (!g || g.revokedAt) throw new AppError("forbidden", "No active access grant for this document.");
    return g;
  }
  const mb = (bytes: number) => Math.floor(bytes / (1024 * 1024));
  async function dropFile(f: StoredFile) { await deps.storage.delete(f.storageKey); await repo.hardDeleteFile(f.id); }
  const safeName = (n: string) => n.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 120) || "document";
  function assertUploadable(docType: string) { if (!getDocumentType(docType)?.uploadable) throw new AppError("validation_failed", `Uploads of type ${docType} are not accepted.`); }
  async function storeUpload(userId: string, input: UploadInput): Promise<StoredFile> {
    assertUploadable(input.docType);
    if (input.bytes.length > cfg.maxInlineUploadBytes) throw new AppError("validation_failed", `Files over ${mb(cfg.maxInlineUploadBytes)} MB must use a direct upload.`);
    const id = newId("file");
    const folder = input.target ? await ensureFolder(userId, input.target) : null;
    const kind = sniff(input.bytes);
    if (kind === "unknown") throw new AppError("validation_failed", "Unsupported file type. Upload a PDF, DOCX, PNG or JPEG.");
    const f: StoredFile = {
      id, userId, folderId: folder?.id ?? null, projectId: null, docType: input.docType, name: safeName(input.name), mime: MIME_BY_KIND[kind]!, sizeBytes: input.bytes.length,
      storageKey: fileKey(userId, id, null, input.isAiGenerated ?? false), contentHash: "", language: null, wordCount: null, isAiGenerated: input.isAiGenerated ?? false, scan: "pending", review: "uploaded", reviewReason: null,
      extractedText: null, deletedAt: null, createdAt: now(),
    };
    await deps.storage.put(f.storageKey, input.bytes, f.mime);
    return finishUpload(f, input.bytes, input.target);
  }
  async function finishUpload(f: StoredFile, bytes: Uint8Array, target?: DocumentTarget): Promise<StoredFile> {
    const kind = sniff(bytes);
    if (kind === "unknown") { await deps.storage.delete(f.storageKey); await repo.hardDeleteFile(f.id); throw new AppError("validation_failed", "Unsupported file type."); }
    const verdict = await deps.scanner.scan(bytes);
    if (verdict === "infected") {
      await deps.storage.delete(f.storageKey); await repo.hardDeleteFile(f.id);
      throw new AppError("validation_failed", "This file was rejected by the security scan and was not saved.");
    }
    let text: string | null = null;
    if (kind === "docx") { try { text = await extractDocxText(bytes); } catch { text = null; } }
    const done: StoredFile = {
      ...f, mime: MIME_BY_KIND[kind]!, sizeBytes: bytes.length, contentHash: createHash("sha256").update(bytes).digest("hex"), scan: "clean",
      extractedText: text, wordCount: text ? wordCount(text) : null, language: text ? detectLanguage(text) : null,
    };
    await repo.saveFile(done);
    if (target && !done.isAiGenerated) await deps.guides?.markDocumentReady?.(done.userId, target, done.docType);
    return done;
  }
  function toPatch(items: { path: string; value: unknown }[]) {
    const patch: Record<string, unknown> = {};
    for (const it of items) {
      const parts = it.path.split("."); let cur = patch;
      parts.slice(0, -1).forEach((p) => { cur[p] ??= {}; cur = cur[p] as Record<string, unknown>; });
      cur[parts.at(-1)!] = it.value;
    }
    const parsed = ProfilePatchSchema.safeParse(patch);
    return parsed.success ? parsed.data : {};
  }
  void PROMPT_VERSION; void sanitiseUntrusted; void ({} as DraftOptions); void ({} as ReviseOptions);
  return api;
}
