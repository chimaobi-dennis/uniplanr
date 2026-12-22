/**
 * Browsers refuse to navigate the top-level page to a `data:` URL, so assigning one to `window.location` silently does nothing.
 * Decode it ourselves into a Blob and click a temporary link: that works everywhere and needs no network request (so the page's
 * connect-src policy is not involved either).
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const m = /^data:([^;,]*)((?:;[^;,]*)*),([\s\S]*)$/.exec(dataUrl);
  if (!m) throw new Error("not a data URL");
  const mime = m[1] || "application/octet-stream";
  const isBase64 = /;base64/i.test(m[2] ?? "");
  const payload = m[3] ?? "";
  if (!isBase64) return new Blob([decodeURIComponent(payload)], { type: mime });
  const bin = atob(payload);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Saves a data URL (or any normal URL) as a file. Browser only. */
export function saveUrlAsFile(url: string, filename: string): void {
  const href = url.startsWith("data:") ? URL.createObjectURL(dataUrlToBlob(url)) : url;
  const a = document.createElement("a");
  a.href = href; a.download = filename; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  if (href !== url) setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
