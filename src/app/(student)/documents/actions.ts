"use server";
import { revalidatePath } from "next/cache";
import { AppError } from "@/contracts";
import type { DocumentTarget, ErrorBody } from "@/contracts";
import { getAccounts } from "@/modules/accounts";
import { getDocuments } from "@/modules/documents";
import { enforce, rateLimiter, rateLimitedError } from "@/lib/rate-limit";
import type { DocumentTone, DocumentLength, StoredFile } from "@/modules/documents";
import { DIRECT_UPLOAD_UNAVAILABLE, MAX_INLINE_UPLOAD_BYTES, UPLOAD_TOO_LARGE, parseTarget, uploadMime, uploadRoute } from "./_lib/upload-limits";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: ErrorBody };

/** Every action authenticates and scopes to the signed-in user inside the action (never trust the client). */
async function run<T>(fn: (userId: string) => Promise<T>, revalidate?: string, opts: { generation?: boolean } = {}): Promise<ActionResult<T>> {
  try {
    const actor = await getAccounts().requireUser();
    if (opts.generation) await enforce("documentGeneration", actor.userId, "You've generated a lot of text in a short time. Please take a short break.");
    const data = await fn(actor.userId);
    if (revalidate) revalidatePath(revalidate);
    return { ok: true, data };
  } catch (e) {
    if (e instanceof AppError || typeof (e as { toBody?: unknown } | null)?.toBody === "function") return { ok: false, error: (e as AppError).toBody() }; // duck-typed: `instanceof` fails across bundled copies
    return { ok: false, error: { code: "internal", message: "Something went wrong. Please try again.", retryable: true } };
  }
}
const docs = () => getDocuments();
const page = (id: string) => `/documents/${id}`;

export async function startDocumentAction(target: DocumentTarget, docType: string, opts: { promptId?: string; acknowledgedAiPolicy?: boolean }) {
  return run(async (u) => (await docs().startDocument(u, target, docType, opts)).id, "/documents");
}
export async function interviewAction(projectId: string, answers: { questionId: string; answer: string }[]) {
  return run((u) => docs().interview(u, projectId, answers), page(projectId), { generation: true });
}
export async function draftAction(projectId: string, opts: { tone?: DocumentTone; length?: DocumentLength }) {
  return run(async (u) => { const v = await docs().draft(u, projectId, opts); return v.id; }, page(projectId), { generation: true });
}
export async function reviseAction(projectId: string, instruction: string, opts: { tone?: DocumentTone; length?: DocumentLength; paragraphIndex?: number }) {
  return run(async (u) => { const v = await docs().revise(u, projectId, instruction, opts); return v.id; }, page(projectId), { generation: true });
}
export async function saveEditAction(projectId: string, body: string) {
  return run(async (u) => { const v = await docs().saveEdit(u, projectId, body); return v.id; }, page(projectId));
}
export async function restoreVersionAction(projectId: string, versionId: string) {
  return run(async (u) => (await docs().restoreVersion(u, projectId, versionId)).id, page(projectId));
}
export async function checkAction(projectId: string) { return run((u) => docs().check(u, projectId), page(projectId), { generation: true }); }
export async function exportAction(projectId: string, format: "pdf" | "docx") { return run((u) => docs().exportDocument(u, projectId, format), page(projectId)); }
export async function deleteProjectAction(projectId: string) { return run((u) => docs().deleteProject(u, projectId), "/documents"); }
export async function restoreProjectAction(projectId: string) { return run((u) => docs().restoreProject(u, projectId), "/documents"); }
export async function deleteFileAction(fileId: string) { return run((u) => docs().deleteFile(u, fileId), "/documents"); }
export async function downloadUrlAction(fileId: string) { return run((u) => docs().downloadUrl(u, fileId)); }
export async function deleteStoryAction(id: string) { return run((u) => docs().deleteStory(u, id), "/documents"); }

type UploadDone = { id: string; proposalId: string | null };
/** Transcripts and CVs with readable text get a profile suggestion; a failure there never fails the upload. */
async function proposalFor(u: string, f: StoredFile): Promise<UploadDone> {
  const prop = (f.docType === "transcript" || f.docType === "cv") && f.extractedText ? await docs().proposeProfileFromUpload(u, f.id).catch(() => null) : null;
  return { id: f.id, proposalId: prop?.id ?? null };
}

/** Inline path: files up to 4 MB travel in this request's body. */
export async function uploadAction(formData: FormData): Promise<ActionResult<UploadDone>> {
  return run(async (u) => {
    const file = formData.get("file");
    if (!(file instanceof File) || !file.size) throw new AppError("validation_failed", "Choose a file to upload.");
    if (file.size > MAX_INLINE_UPLOAD_BYTES) throw new AppError("validation_failed", "That file is too large to send this way. Reload the page and try again.");
    const docType = String(formData.get("docType") ?? "other");
    const f = await docs().uploadFile(u, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), docType, target: parseTarget(formData.get("target")) });
    return proposalFor(u, f);
  }, "/documents");
}

/**
 * Direct path, step 1: files over 4 MB and up to 50 MB. Records the pending file and returns a short-lived URL the browser PUTs the
 * bytes to. Nothing is usable until step 2 has read the object back and scanned it. Arguments come from the browser, so every one
 * is checked here and again by the module (type, size, kind).
 */
export async function createDirectUploadAction(input: { name: string; sizeBytes: number; mime: string; docType: string; target?: string }): Promise<ActionResult<{ fileId: string; uploadUrl: string }>> {
  return run(async (u) => {
    const i = (input ?? {}) as Record<string, unknown>;
    const name = typeof i.name === "string" ? i.name.slice(0, 255) : ""; const sizeBytes = typeof i.sizeBytes === "number" ? i.sizeBytes : Number.NaN;
    const route = uploadRoute(sizeBytes);
    if (!name || !Number.isInteger(sizeBytes) || route === "empty") throw new AppError("validation_failed", "Choose a file to upload.");
    if (route === "too_large") throw new AppError("validation_failed", UPLOAD_TOO_LARGE);
    if (route === "inline") throw new AppError("validation_failed", "This file is small enough to upload normally. Reload the page and try again.");
    const mime = uploadMime(name, typeof i.mime === "string" ? i.mime : "");
    if (!mime) throw new AppError("validation_failed", "Unsupported file type. Upload a PDF, DOCX, PNG or JPEG.");
    // Each attempt reserves storage and a signed URL, so it has its own allowance (no shared policy fits: documentGeneration is the AI budget).
    const rl = await rateLimiter().consume(`documentDirectUpload:${u}`, 20, 60 * 60_000);
    if (!rl.allowed) throw rateLimitedError(rl, "You've started a lot of large uploads in a short time. Please take a short break.");
    try {
      const d = await docs().createDirectUpload(u, { name, mime, sizeBytes, docType: typeof i.docType === "string" ? i.docType : "other", target: parseTarget(i.target) });
      return { fileId: d.fileId, uploadUrl: d.uploadUrl };
    } catch (e) {
      // File storage that cannot take browser uploads: say what the student can still do, with the size this form actually applies.
      if ((e as { code?: string } | null)?.code === "provider_unavailable") throw new AppError("provider_unavailable", DIRECT_UPLOAD_UNAVAILABLE);
      throw e;
    }
  });
}

/** Direct path, step 2: the server reads the uploaded object back, checks size and kind, scans it and only then makes it usable. Owner-only. */
export async function completeDirectUploadAction(fileId: string): Promise<ActionResult<UploadDone>> {
  return run(async (u) => {
    if (typeof fileId !== "string" || !fileId || fileId.length > 200) throw new AppError("validation_failed", "Upload not found. Please try again.");
    return proposalFor(u, await docs().completeDirectUpload(u, fileId));
  }, "/documents");
}

/** The browser could not send the bytes: drop the pending record now instead of waiting for the daily clean-up. Best effort. */
export async function abandonDirectUploadAction(fileId: string): Promise<ActionResult> {
  return run(async (u) => { if (typeof fileId === "string" && fileId) await docs().abandonDirectUpload(u, fileId); return null; });
}
export async function confirmProposalAction(proposalId: string, paths: string[]) { return run((u) => docs().confirmProfileProposal(u, proposalId, paths), "/documents"); }
export async function dismissProposalAction(proposalId: string) { return run((u) => docs().dismissProfileProposal(u, proposalId), "/documents"); }
