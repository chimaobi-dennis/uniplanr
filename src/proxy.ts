import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only (Next 16 `proxy`): checks that a session cookie EXISTS before sending someone to a protected area.
 * It never decides authorisation. Every page, server action and route handler re-checks through
 * `getAccounts().requireUser()/requireRole()` and `can()`.
 * Adds stricter headers for the admin area and keeps auth pages out of caches.
 */
const SESSION_COOKIE = "uniplanr-session";
const E2E_COOKIE = "uniplanr-e2e-session";

const MAINTENANCE_EXEMPT = ["/admin", "/login", "/2fa", "/logout", "/forgot-password", "/reset-password", "/magic"];
const MAINTENANCE_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Back soon</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem"><h1>We are doing some maintenance</h1><p>Uniplanr is briefly unavailable. Your plan and deadlines are safe. Please check back in a few minutes.</p></body></html>';

const PROTECTED = ["/account", "/dashboard", "/documents", "/plan", "/settings", "/upgrade", "/admin"];

const anyReal = () => Object.entries(process.env).some(([k, v]) => k.startsWith("MODULE_") && v === "real") || process.env.NODE_ENV === "production";

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // `next dev` renders in a different process than the instrumentation hook, so each process configures the real modules itself (idempotent, memoised).
  if (anyReal() && !pathname.startsWith("/_next")) await (await import("@/composition")).startServer();
  if (pathname.startsWith("/api/")) return NextResponse.next();
  // Maintenance mode (set in the admin console): students get a notice. Staff, sign-in and the second factor stay reachable so it can be switched off.
  if (anyReal() && !MAINTENANCE_EXEMPT.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && (await (await import("@/modules/_shared/system-settings")).isMaintenanceMode())) {
    return new NextResponse(MAINTENANCE_HTML, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "300" } });
  }
  // The console's front door is a real redirect (a streamed page redirect would answer 200).
  if (pathname === "/admin" || pathname === "/admin/") return NextResponse.redirect(new URL("/admin/dashboard", req.url));
  // Unknown programme/university slug: answer a real 404 before any shell streams (a request-time notFound() would be a 200).
  const detail = /^\/(programs|universities)\/([^/]+)$/.exec(pathname);
  if (detail && anyReal()) {
    const { slugExists } = await import("@/app/(catalog)/_lib/slug-index");
    const slug = decodeURIComponent(detail[2]!);
    if ((await slugExists(detail[1] === "programs" ? "program" : "university", slug)) === false) {
      let html: string | undefined;
      try { const r = await fetch(new URL("/missing", req.url), { headers: { accept: "text/html" } }); if (r.ok) html = await r.text(); } catch { /* fall through to the static page */ }
      html ??= '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>Not found</title><h1>We could not find that page</h1><p><a href="/programs">Browse programmes</a></p>';
      return new NextResponse(html, { status: 404, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
  }
  const e2e = ["1", "true"].includes(process.env.E2E_AUTH ?? "") && process.env.NODE_ENV !== "production" && req.cookies.has(E2E_COOKIE);
  const hasSession = req.cookies.has(SESSION_COOKIE) || e2e;

  if (PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
    return NextResponse.redirect(url);
  }

  const res = NextResponse.next();
  if (pathname.startsWith("/admin")) {
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("X-Frame-Options", "DENY");
    res.headers.set("Referrer-Policy", "no-referrer");
  }
  if (["/login", "/register", "/forgot-password", "/reset-password", "/verify", "/2fa", "/magic", "/invite"].includes(pathname)) {
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer"); // tokens travel in the query string
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
