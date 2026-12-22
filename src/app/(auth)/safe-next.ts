/** Only same-site relative paths: blocks open redirects (`//evil.com`, `https://...`, `/\evil`). */
export function safeNext(v: FormDataEntryValue | string | null | undefined, fallback = "/"): string {
  const s = typeof v === "string" ? v : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : fallback;
}
