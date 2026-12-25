"use server";
import { revalidatePath } from "next/cache";
import { AppError } from "@/contracts";
import type { DocumentTarget, ErrorBody } from "@/contracts";
import { getAccounts } from "@/modules/accounts";
import { getDocuments } from "@/modules/documents";
import { enforce } from "@/lib/rate-limit";
import type { DocumentTone, DocumentLength } from "@/modules/documents";
import { MAX_INLINE_UPLOAD_BYTES, UPLOAD_TOO_LARGE } from "./_lib/upload-limits";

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

export async function uploadAction(formData: FormData): Promise<ActionResult<{ id: string; proposalId: string | null }>> {
  return run(async (u) => {
    const file = formData.get("file");
    if (!(file instanceof File) || !file.size) throw new AppError("validation_failed", "Choose a file to upload.");
    if (file.size > MAX_INLINE_UPLOAD_BYTES) throw new AppError("validation_failed", UPLOAD_TOO_LARGE);
    const docType = String(formData.get("docType") ?? "other");
    const t = String(formData.get("target") ?? "");
    const [type, ...rest] = t.split(":");
    const target = type === "program_edition" || type === "scholarship_edition" ? ({ type, id: rest.join(":") } as DocumentTarget) : undefined;
    const f = await docs().uploadFile(u, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), docType, target });
    const prop = (docType === "transcript" || docType === "cv") && f.extractedText ? await docs().proposeProfileFromUpload(u, f.id).catch(() => null) : null;
    return { id: f.id, proposalId: prop?.id ?? null };
  }, "/documents");
}
export async function confirmProposalAction(proposalId: string, paths: string[]) { return run((u) => docs().confirmProfileProposal(u, proposalId, paths), "/documents"); }
export async function dismissProposalAction(proposalId: string) { return run((u) => docs().dismissProfileProposal(u, proposalId), "/documents"); }
