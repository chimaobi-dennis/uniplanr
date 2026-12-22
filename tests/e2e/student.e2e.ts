import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers/auth";
import { expectNoA11yViolations } from "./helpers/a11y";
import { knownIssue } from "./helpers/known";

test.describe("student workspace, free plan", () => {
  test.beforeEach(async ({ context, baseURL }) => { await signInAs(context, "student", baseURL!); });

  test("new student sees an empty dashboard that points to the chat", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.getByText("Your plan starts in the chat")).toBeVisible();
    await page.getByRole("link", { name: "Start chatting" }).click();
    await expect(page).toHaveURL(/\/start/);
  });

  test("/plan without a profile sends the student to the chat, not an error", async ({ page }) => {
    await page.goto("/plan");
    await expect(page).toHaveURL(/\/start/);
  });

  test("profile page offers the chat when there is no profile yet", async ({ page }) => {
    await page.goto("/profile");
    await expect(page.getByText("No profile yet")).toBeVisible();
  });

  test("SMS reminders are gated on the free plan, email and in-app are not", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByText(/SMS reminders are a Pro feature/)).toBeVisible();
    for (const kind of ["Deadlines", "Stalled steps", "Your appointments", "Account and tips"]) {
      await expect(page.getByLabel(`${kind} by sms`)).toBeDisabled();
      await expect(page.getByLabel(`${kind} by email`)).toBeEnabled();
      await expect(page.getByLabel(`${kind} by in app`)).toBeEnabled();
    }
    await expect(page.getByRole("link", { name: "Upgrade" })).toHaveAttribute("href", /\/pricing/);
  });

  test("usage meters show the free allowance", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByText("1 of 1 left")).toBeVisible();
  });

  test("deleting the account needs the typed confirmation", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByRole("button", { name: "Delete account" })).toBeDisabled();
  });

  test("advisor page is a premium teaser on the free plan", async ({ page }) => {
    await page.goto("/advisor");
    await expect(page.getByText("Talk to a human advisor")).toBeVisible();
    await expect(page.getByRole("link", { name: "See Premium" })).toBeVisible();
  });

  test("documents page: upload types and privacy copy; slot meter agrees with settings", async ({ page }) => {
    knownIssue("WS-M / WS-L", "/documents says 'Your pro plan, AI documents: 3 of 3 left' while /settings says free, '1 of 1 left' for the same user");
    await page.goto("/documents");
    await expect(page.getByText(/AI documents: 1 of 1 left/)).toBeVisible();
  });

  test("signed-in pages: a single main landmark and no axe violations", async ({ page }) => {
    knownIssue("WS-C / WS-I", "student pages render <main> inside <main> (root layout + student shell): duplicate landmark");
    for (const path of ["/dashboard", "/settings", "/profile", "/saved", "/inbox", "/advisor"]) {
      await page.goto(path);
      await expect(page.getByRole("main")).toHaveCount(1);
      await expectNoA11yViolations(page);
    }
  });
});

test.describe("free versus pro", () => {
  test("scholarship page: free sees a teaser, pro sees the full detail", async () => {
    knownIssue("WS-L / WS-B", "needs a seeded plan (POST /api/e2e/seed-profile) and a way to set the plan (billing fake setPlan is not reachable over HTTP: add E2E-only POST /api/e2e/set-plan {userId, plan})");
    // free: /plan/<id>/scholarships/<edition> shows name + deadline + 'Upgrade to see eligibility and how to apply'
    // pro:  same URL shows eligibility, amount, application steps
  });
  test("pro student can enable SMS reminders after verifying a phone number", async () => {
    knownIssue("WS-L / WS-B / WS-K", "same set-plan hook; phone verification code is visible in WS-B fake SMS outbox only");
  });
  test("budget exhausted degrades chat gracefully with one upgrade offer", async () => {
    knownIssue("WS-L", "needs usage injection (E2E-only POST /api/e2e/spend)");
  });
});
