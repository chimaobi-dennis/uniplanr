import type { BrowserContext } from "@playwright/test";

export type Role = "student" | "premium" | "admin" | "editor" | "support" | "viewer";

/**
 * Fake sign-in for e2e. Placeholder until WS-B (accounts) lands: it will set a signed test-session cookie
 * accepted only when E2E_AUTH=1 on a non-production server. Until then journeys that need it stay test.fixme.
 */
export async function signInAs(context: BrowserContext, role: Role, opts: { userId?: string; baseURL: string }) {
  await context.addCookies([
    { name: "uniplanr-e2e-session", value: encodeURIComponent(JSON.stringify({ role, userId: opts.userId ?? `e2e-${role}` })), url: opts.baseURL, httpOnly: true, sameSite: "Lax" },
  ]);
}

export const ROLES: Role[] = ["student", "premium", "admin", "editor", "support", "viewer"];
