import { expect, test } from "@playwright/test";
import { seedProfile, signInAs } from "./helpers/auth";
import { knownIssue } from "./helpers/known";

// T1-T3: a student with a profile gets matches and a plan (fake matching + guides). The fake chat cannot extract a profile, so it is seeded via WS-B's hook.
test.describe("profile to matches to plan", () => {
  test.beforeEach(async ({ context, baseURL }) => { await signInAs(context, "student", baseURL!); });

  test("seeded profile shows on /profile and the dashboard stops asking to chat", async ({ page }) => {
    await seedProfile(page.request);
    await page.goto("/profile");
    await expect(page.getByText("No profile yet")).toHaveCount(0);
    await page.goto("/dashboard");
    await expect(page.getByText("Your plan starts in the chat")).toHaveCount(0);
  });

  test("plan has the four tracks with admission steps, and survives a reload", async ({ page }) => {
    await seedProfile(page.request);
    await page.goto("/plan");
    await expect(page).toHaveURL(/\/plan\/[^/]+$/, { timeout: 30_000 });
    const url = page.url();
    await expect(page.getByRole("heading", { name: "Your plan", level: 1 })).toBeVisible({ timeout: 30_000 });
    for (const track of ["Admission", "Scholarships", "Visa / Residence permit", "Pre-arrival"]) {
      await expect(page.getByRole("tab", { name: track })).toBeVisible();
    }
    await expect(page.getByRole("progressbar", { name: "Admission progress" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Mark .* done/ }).first()).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole("heading", { name: "Your plan", level: 1 })).toBeVisible({ timeout: 30_000 });
  });

  test("marking a step done moves progress", async ({ page }) => {
    knownIssue("WS-I", "clicking \"Mark \u201cChoose and add your programmes\u201d done\" leaves progress at 0/2 (fake mode); confirm whether a prerequisite blocks it and, if so, show why");
    await seedProfile(page.request);
    await page.goto("/plan");
    await expect(page.getByText(/^0\/\d+ steps$/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /Mark .* done/ }).first().click();
    await expect(page.getByText(/^1\/\d+ steps$/)).toBeVisible();
  });
});
