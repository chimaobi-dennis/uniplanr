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
