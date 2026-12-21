import type { BrowserContext } from "@playwright/test";

/** Roles accepted by the WS-B e2e hook (accounts, branch claude/accounts-83573c). */
export type Role = "student" | "advisor" | "support" | "content_editor" | "catalog_manager" | "admin" | "owner";
export const ROLES: Role[] = ["student", "advisor", "support", "content_editor", "catalog_manager", "admin", "owner"];
export const ADMIN_ROLES: Role[] = ROLES.filter((r) => r !== "student");

/**
 * Fake sign-in. Works only when the server runs with E2E_AUTH=1 and NODE_ENV !== "production"
 * (playwright.config.ts sets E2E_AUTH=1 for the dev webServer). Session user id is `e2e_<role>`.
 */
export async function signInAs(context: BrowserContext, role: Role, baseURL: string) {
  await context.addCookies([{ name: "uniplanr-e2e-session", value: role, url: baseURL, httpOnly: true, sameSite: "Lax" }]);
}

export const e2eUserId = (role: Role) => `e2e_${role}`;

/** Dev-only seeding via WS-B's POST /api/e2e/seed-user (E2E_AUTH=1). legacyHash = bcrypt "$2y$..." string from the legacy app (synthetic only). */
export async function seedUser(
  request: import("@playwright/test").APIRequestContext,
  body: { email: string; password?: string; legacyHash?: string; roles?: string[]; name?: string; verified?: boolean; twoFactorSecret?: string },
) {
  const res = await request.post("/api/e2e/seed-user", { data: body });
  if (res.status() !== 201) throw new Error(`seed-user failed: ${res.status()}`);
  return (await res.json()) as { id: string; email: string };
}

/** Reads the fake mailer outbox (GET /api/e2e/outbox) for reset/verify/magic links. */
export async function readOutbox(request: import("@playwright/test").APIRequestContext) {
  const res = await request.get("/api/e2e/outbox");
  return ((await res.json()) as { messages: Array<{ to: string; template: string; data: Record<string, unknown> }> }).messages;
}
