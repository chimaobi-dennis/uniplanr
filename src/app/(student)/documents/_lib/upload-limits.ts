/**
 * Largest file the upload form accepts. Uploads travel in a server action body: next.config.ts allows 4.5 MB and Vercel cuts a
 * request off at the same size, so 4 MB of file leaves room for the form fields and multipart framing.
 * Larger files need the direct-to-storage flow (DocumentsApi.createDirectUpload), which the form does not use yet.
 */
export const MAX_INLINE_UPLOAD_BYTES = 4 * 1024 * 1024;
export const UPLOAD_TOO_LARGE = "That file is over 4 MB. Compress it or export a smaller PDF, then try again.";
