import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers/auth";
import { PROGRAMME } from "./helpers/env";
import { knownIssue } from "./helpers/known";

// Writing slots: free plan has 1 AI document. Starting a draft consumes the slot once per target+docType (WS-M, billing fake).
const START = `/documents/start?target=program_edition:${PROGRAMME.editionId}&type=sop`;

test.describe("document writing slot", () => {
  test.beforeEach(async ({ context, baseURL }) => { await signInAs(context, "student", baseURL!); });

  test("start page shows the requirement, the usage meter and needs an acknowledgement before Start", async ({ page }) => {
    knownIssue("WS-M", "fake documents module does not know catalogue edition ed_ds_ht2027 (AppError not_found: Programme edition not found), and the unhandled AppError crashes /documents/start instead of a 404; fake should resolve editions through getCatalog()");
    await page.goto(START);
    await expect(page.getByRole("heading", { name: "Write with Uniplanr" })).toBeVisible();
    await expect(page.getByText("What this document needs")).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Start|Continue writing)$/ })).toBeDisabled();
  });

  test("a malformed target is a 404, not a crash", async ({ page }) => {
    knownIssue("WS-M", "malformed target: the notFound() inside Suspense is not rendered in the page (check after the fix above)");
    await page.goto("/documents/start?target=nonsense&type=sop");
    await expect(page.getByText(/could not be found/i)).toBeVisible(); // status stays 200 because the page streams inside Suspense (noindex)
  });

  test("anonymous visitors are sent to log in", async ({ browser, baseURL }) => {
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await page.goto(START);
    await expect(page).toHaveURL(/\/login/);
    await ctx.close();
  });

  test("starting once consumes the free slot; the same document again does not consume another", async ({ page }) => {
    knownIssue("WS-M", "fake documents module does not know catalogue edition ed_ds_ht2027 (AppError not_found: Programme edition not found), and the unhandled AppError crashes /documents/start instead of a 404; fake should resolve editions through getCatalog()");
    await page.goto("/settings");
    await expect(page.getByText("1 of 1 left")).toBeVisible();
    await page.goto(START);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /^Start$/ }).click();
    await page.waitForURL(/\/documents\/[^/]+$/, { timeout: 30_000 });
    await page.goto("/settings");
    await expect(page.getByText("0 of 1 left")).toBeVisible();
    // same target + type: continues the existing project, slot count unchanged
    await page.goto(START);
    await expect(page.getByRole("button", { name: "Continue writing" })).toBeVisible();
    await page.goto("/settings");
    await expect(page.getByText("0 of 1 left")).toBeVisible();
  });
});
