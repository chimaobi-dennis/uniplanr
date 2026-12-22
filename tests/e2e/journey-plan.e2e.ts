import { expect, test } from "@playwright/test";
import { seedProfile, signInAs } from "./helpers/auth";
import { knownIssue } from "./helpers/known";

// T1-T3: a student with a profile gets matches and a dated plan (fake matching + guides; fake chat cannot extract a profile, so it is seeded).
test.describe("profile to matches to plan", () => {
  test.beforeEach(async ({ context, baseURL }) => { await signInAs(context, "student", baseURL!); });

  test("seeded profile shows on /profile and the dashboard builds a plan", async ({ page, request }) => {
    knownIssue("WS-I / WS-E", "same as the plan test: no guide is created from the seeded profile");
    await seedProfile(page.request);
    void request;
    await page.goto("/profile");
    await expect(page.getByText("No profile yet")).toHaveCount(0);
    await page.goto("/dashboard");
    await expect(page.getByText("Your plan starts in the chat")).toHaveCount(0);
  });

  test("plan lists the matched programmes with dated steps and survives a reload", async ({ page }) => {
    knownIssue("WS-I / WS-E", "with a seeded, complete profile (SEED_PROFILE) the fake-mode seed in (student)/_lib/context.ts creates no guide: /dashboard keeps the empty state and /plan redirects to /start (Prisma crash is fixed in 6c92ca4)");
    await seedProfile(page.request);
    await page.goto("/plan");
    await expect(page).toHaveURL(/\/plan/);
    await expect(page.getByText(/Data Science/).first()).toBeVisible({ timeout: 30_000 });
    // deadlines are dated, in the university's zone
    await expect(page.getByText(/2027/).first()).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(/\/plan/);
    await expect(page.getByText(/Data Science/).first()).toBeVisible({ timeout: 30_000 });
  });
});
