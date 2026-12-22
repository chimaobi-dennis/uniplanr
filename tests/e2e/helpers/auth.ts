import { expect, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { STRONG_PASSWORD, uniqueEmail } from "./env";

/** Roles accepted by the WS-B e2e hook (cookie `uniplanr-e2e-session=<role>`, needs E2E_AUTH=1 and NODE_ENV !== "production"). */
export type Role = "student" | "advisor" | "support" | "content_editor" | "catalog_manager" | "admin" | "owner";
export const ROLES: Role[] = ["student", "advisor", "support", "content_editor", "catalog_manager", "admin", "owner"];
export const ADMIN_ROLES: Role[] = ROLES.filter((r) => r !== "student");

export async function signInAs(context: BrowserContext, role: Role, baseURL: string) {
  await context.addCookies([{ name: "uniplanr-e2e-session", value: role, url: baseURL, httpOnly: true, sameSite: "Lax" }]);
}
export const roleCookie = (role: Role) => `uniplanr-e2e-session=${role}`;
export const e2eUserId = (role: Role) => `e2e_${role}`;

/** POST /api/e2e/seed-user (WS-B). legacyHash = bcrypt "$2y$..." from the legacy app (synthetic only). */
export async function seedUser(
  request: APIRequestContext,
  body: { email: string; password?: string; legacyHash?: string; roles?: string[]; name?: string; verified?: boolean; twoFactorSecret?: string },
) {
  const res = await request.post("/api/e2e/seed-user", { data: body });
  if (res.status() !== 201) throw new Error(`seed-user failed: ${res.status()} ${await res.text()}`);
  return (await res.json()) as { id: string; email: string };
}

export type OutboxMessage = { to: string; template: string; data: Record<string, unknown> };
/** GET /api/e2e/outbox (WS-B): the fake mailer's sent mail. */
export async function readOutbox(request: APIRequestContext): Promise<OutboxMessage[]> {
  const res = await request.get("/api/e2e/outbox");
  return ((await res.json()) as { messages: OutboxMessage[] }).messages;
}
export async function waitForMail(request: APIRequestContext, to: string, template?: string, timeoutMs = 10_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const m = (await readOutbox(request)).filter((x) => x.to.toLowerCase() === to.toLowerCase() && (!template || x.template === template));
    if (m.length) return m[m.length - 1]!;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no mail to ${to}${template ? ` (${template})` : ""} in outbox`);
}

/** Synthetic profile close to the accounts fixture: Nigerian bachelor in computer science, GPA 4.2/5, IELTS 7, wants autumn 2027. */
export const SEED_PROFILE = {
  personal: { displayName: "E2E Student", nationality: "NG", residenceCountry: "NG", timeZone: "Africa/Lagos" },
  academic: {
    highestDegree: { level: "bachelor", field: "computer_science", country: "NG", completionYear: 2025, expected: false },
    grade: { scale: "gpa_5", value: 4.2 },
    coursework: [{ subject: "mathematics", credits: 21 }],
    languageTests: [{ test: "ielts_academic", overall: 7, year: 2026, planned: false }],
    workExperience: "2-3",
  },
  preferences: { desiredDegreeType: "master", interestKeywords: ["data", "machine learning"], desiredFields: ["computer_science"], studyEnvironments: [], targetIntake: "HT_2027" },
};

/** POST /api/e2e/seed-profile (WS-B): writes a profile for the current session user (cookie on `request`'s context). */
export async function seedProfile(request: APIRequestContext, profile: object = SEED_PROFILE) {
  const res = await request.post("/api/e2e/seed-profile", { data: { profile } });
  if (res.status() !== 201) throw new Error(`seed-profile failed: ${res.status()} ${await res.text()}`);
}

/**
 * A brand-new student, signed in through the real login form. The shared `student` cookie is one identity for the whole server, so any test
 * that changes state (profile, plan progress, documents) or needs an empty account must use this instead, or it depends on which test ran first.
 */
export async function signInFresh(page: Page, tag = "fresh"): Promise<{ email: string }> {
  const email = uniqueEmail(tag);
  await seedUser(page.request, { email, password: STRONG_PASSWORD, verified: true });
  await page.context().clearCookies(); // drop the shared role cookie so the real session is the only identity
  await page.goto("/login");
  await page.getByLabel("Email").first().fill(email);
  await page.getByLabel("Password").fill(STRONG_PASSWORD);
  await page.getByRole("button", { name: /^log in$/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
  return { email };
}
