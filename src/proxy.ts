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

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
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
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
