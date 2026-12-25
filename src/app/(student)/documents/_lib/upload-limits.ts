/**
 * Upload size rules shared by the form (browser) and the server actions. Pure: no imports, safe on both sides.
 *
 * Inline: up to 4 MB travels in a server action body. next.config.ts allows 4.5 MB and Vercel cuts a request off at the same size,
 * so 4 MB of file leaves room for the form fields and multipart framing.
 * Direct: over 4 MB and up to 50 MB the browser sends the bytes straight to file storage through a short-lived signed URL
 * (DocumentsApi.createDirectUpload / completeDirectUpload); the server then reads the object back, checks and scans it.
 */
import type { DocumentTarget } from "@/contracts";

export const MAX_INLINE_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_DIRECT_UPLOAD_BYTES = 50 * 1024 * 1024;
export const UPLOAD_TOO_LARGE = "That file is over 50 MB. Compress it or export a smaller PDF, then try again.";
/** Shown when file storage cannot take browser uploads (no Supabase Storage configured), so only the inline path exists. */
export const DIRECT_UPLOAD_UNAVAILABLE = "Files over 4 MB can't be uploaded yet. Compress the file or export a smaller PDF, then try again.";
export const UPLOAD_HELP = "Up to 50 MB per file (PDF, DOCX, PNG or JPEG). Files are scanned and encrypted. Only you (and an advisor you choose) can open them.";

export type UploadRoute = "empty" | "inline" | "direct" | "too_large";
/** Which path a file of this size takes. */
export function uploadRoute(sizeBytes: number): UploadRoute {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return "empty";
  if (sizeBytes <= MAX_INLINE_UPLOAD_BYTES) return "inline";
  return sizeBytes <= MAX_DIRECT_UPLOAD_BYTES ? "direct" : "too_large";
}

const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
};
/**
 * The content type to declare for a direct upload, or null when the file is not an accepted kind. The extension decides (browsers
 * report an empty or odd type for some files); a browser-reported type that names a different accepted kind is refused.
 * This is a courtesy check only: the server sniffs the real bytes after upload.
 */
export function uploadMime(name: string, browserType = ""): string | null {
  const byExt = MIME_BY_EXT[name.toLowerCase().split(".").pop() ?? ""] ?? null;
  const known = Object.values(MIME_BY_EXT).includes(browserType) ? browserType : null;
  if (byExt && known && byExt !== known) return null;
  return byExt ?? known;
}

/** Parses the form's `target` field ("program_edition:<id>" or "scholarship_edition:<id>"); anything else means no target. */
export function parseTarget(raw: unknown): DocumentTarget | undefined {
  if (typeof raw !== "string") return undefined;
  const [type, ...rest] = raw.split(":"); const id = rest.join(":");
  return (type === "program_edition" || type === "scholarship_edition") && id ? { type, id } : undefined;
}

/** "Uploading 12.3 of 20.0 MB (61%)". */
export function progressText(loaded: number, total: number): string {
  const mb = (n: number) => (n / (1024 * 1024)).toFixed(1);
  if (!(total > 0)) return "Uploading…";
  const done = Math.min(Math.max(loaded, 0), total);
  return `Uploading ${mb(done)} of ${mb(total)} MB (${Math.floor((done / total) * 100)}%)`;
}
