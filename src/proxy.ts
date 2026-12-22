import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only (Next 16 `proxy`): checks that a session cookie EXISTS before sending someone to a protected area.
 * It never decides authorisation. Every page, server action and route handler re-checks through
 * `getAccounts().requireUser()/requireRole()` and `can()`.
 * Adds stricter headers for the admin area and keeps auth pages out of caches.
 */
const SESSION_COOKIE = "uniplanr-session";
const E2E_COOKIE = "uniplanr-e2e-session";

const PROTECTED = ["/account", "/dashboard", "/documents", "/plan", "/settings", "/admin"];

const anyReal = () => Object.entries(process.env).some(([k, v]) => k.startsWith("MODULE_") && v === "real") || process.env.NODE_ENV === "production";

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // `next dev` renders in a different process than the instrumentation hook, so each process configures the real modules itself (idempotent, memoised).
  if (anyReal() && !pathname.startsWith("/_next")) await (await import("@/composition")).startServer();
  if (pathname.startsWith("/api/")) return NextResponse.next();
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
