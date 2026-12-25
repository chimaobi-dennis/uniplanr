/**
 * Response security headers for every route (applied from next.config.ts `headers()`).
 *
 * CSP choice: the site uses Cache Components / partial prerendering, and the Next 16 guide says nonce-based CSP forces every page to
 * dynamic rendering and is incompatible with PPR. The experimental SRI/hash route is still marked experimental. So script-src keeps
 * 'unsafe-inline' (Next's own bootstrap and RSC payload are inline scripts) and the rest of the policy does the containing:
 * no plugins, no <base> hijack, no framing, forms only to ourselves, connections only to named origins. Revisit when SRI is stable.
 *
 * Origins named here and why:
 *  - challenges.cloudflare.com: Turnstile script and frame on the auth forms.
 *  - Sentry ingest: browser error reports (only used when SENTRY_DSN is set).
 *  - Supabase (connect-src only, and only when SUPABASE_URL is set): the documents page sends files over 4 MB straight from the browser
 *    to Supabase Storage through a short-lived signed upload URL (one PUT; see documents/_lib/direct-put.ts). That is the browser's
 *    only call to Supabase: database access and every other storage call stay server-side, and no Supabase key reaches the browser.
 *    The origin is read from the environment when the headers are built (next.config.ts passes it in); it is never written in the repo.
 *  - Stripe is NOT listed: checkout is a server-side redirect to Stripe's hosted page. Add it here, with the reason, if that changes.
 */
export interface HeaderOptions {
  dev?: boolean;
  /** Value of SUPABASE_URL, if any. Only its origin is used, and only if it is a plain https origin (see `storageOrigin`). */
  supabaseUrl?: string;
}

const TURNSTILE = "https://challenges.cloudflare.com";
const SENTRY = ["https://*.ingest.sentry.io", "https://*.ingest.de.sentry.io", "https://*.ingest.us.sentry.io"];

/**
 * The origin to allow for direct uploads, or null. The value comes from configuration, so it is treated as untrusted text: it must
 * parse as a URL, be https (plain http only for a local Supabase on localhost/127.0.0.1), and its origin must consist solely of
 * host-name characters and an optional port. Anything else (spaces, `;`, `,`, quotes, wildcards, credentials-only tricks) is dropped,
 * so a malformed value can never add a source or a directive to the policy. Path, query and fragment are discarded.
 */
export function storageOrigin(raw: string | undefined | null): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return null;
  return /^https?:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/.test(u.origin) ? u.origin : null;
}

export function contentSecurityPolicy({ dev = false, supabaseUrl }: HeaderOptions = {}): string {
  const storage = storageOrigin(supabaseUrl);
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", TURNSTILE, ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https:"], // programme and university logos come from many hosts
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...SENTRY, ...(storage ? [storage] : []), ...(dev ? ["ws:", "http:"] : [])],
    "frame-src": [TURNSTILE],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "manifest-src": ["'self'"],
  };
  const body = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (!dev) body.push("upgrade-insecure-requests");
  return body.join("; ");
}

export function securityHeaders(opts: HeaderOptions = {}): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(opts) },
    ...(opts.dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    { key: "X-DNS-Prefetch-Control", value: "on" },
  ];
}
