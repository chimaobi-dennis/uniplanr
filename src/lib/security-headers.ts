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
 *  - Stripe and Supabase are NOT listed: checkout is a server-side redirect to Stripe's hosted page and the browser never calls Supabase
 *    (all database access is server-side). Add them here, with the reason, if that changes.
 */
export interface HeaderOptions { dev?: boolean }

const TURNSTILE = "https://challenges.cloudflare.com";
const SENTRY = ["https://*.ingest.sentry.io", "https://*.ingest.de.sentry.io", "https://*.ingest.us.sentry.io"];

export function contentSecurityPolicy({ dev = false }: HeaderOptions = {}): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", TURNSTILE, ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https:"], // programme and university logos come from many hosts
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", ...SENTRY, ...(dev ? ["ws:", "http:"] : [])],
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
