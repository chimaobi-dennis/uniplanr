/**
 * Browser-only: sends a file straight to file storage through a signed upload URL.
 * Request format (Supabase Storage "Upload with a signed URL"): one `PUT` to the signed URL, the raw file as the body and a
 * `Content-Type` header; the token in the URL is the only credential, so no cookies, API key or Authorization header are sent.
 * XMLHttpRequest rather than fetch because only it reports upload progress. The storage origin must be in the CSP `connect-src`
 * (src/lib/security-headers.ts adds it from SUPABASE_URL).
 */
export type PutResult = { ok: true } | { ok: false; status: number };

export function putFile(url: string, file: Blob, mime: string, onProgress?: (loaded: number, total: number) => void): Promise<PutResult> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.withCredentials = false;
    xhr.setRequestHeader("Content-Type", mime);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded, e.total); };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300 ? { ok: true } : { ok: false, status: xhr.status });
    // status 0: offline, blocked by the content security policy or CORS, or the connection dropped
    xhr.onerror = xhr.onabort = xhr.ontimeout = () => resolve({ ok: false, status: 0 });
    xhr.send(file);
  });
}

/** What to tell the student when the PUT did not succeed. */
export function putFailureMessage(status: number): string {
  if (status === 413) return "File storage refused that file as too large. Compress it or export a smaller PDF, then try again.";
  if (status === 0) return "The upload did not go through. Check your connection and try again.";
  return "File storage did not accept the upload. Please try again; if it keeps failing, try a smaller file.";
}
