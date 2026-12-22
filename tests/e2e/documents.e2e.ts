import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers/auth";
import { PROGRAMME } from "./helpers/env";
import { knownIssue } from "./helpers/known";

// Writing slots: free plan has 1 AI document. Starting a draft consumes the slot once per target+docType (WS-M, billing fake).
const START = `/documents/start?target=program_edition:${PROGRAMME.editionId}&type=sop`;

test.describe("document writing slot", () => {
  test.beforeEach(async ({ context, baseURL }) => { await signInAs(context, "student", baseURL!); });

  test("start page shows the requirement, the free usage meter and the Start button", async ({ page }) => {
    await page.goto(START);
    await expect(page.getByRole("heading", { name: "Write with Uniplanr" })).toBeVisible();
    await expect(page.getByText("What this document needs")).toBeVisible();
    await expect(page.getByText(/AI documents: 1 of 1 left/)).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Start|Continue writing)$/ })).toBeEnabled(); // AI allowed for this document, so no acknowledgement gate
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

  test("starting a document opens the project; the slot is only consumed by the first AI draft", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByText("1 of 1 left")).toBeVisible();
    await page.goto(START);
    // retry until React has hydrated the button (next dev)
    await expect(async () => {
      await page.getByRole("button", { name: /^Start$/ }).click({ timeout: 2000 });
      await page.waitForURL(/\/documents\/[^/]+$/, { timeout: 4000 });
    }).toPass({ timeout: 45_000 });
    await page.goto("/settings");
    await expect(page.getByText("1 of 1 left")).toBeVisible();
  });

  test("first AI draft consumes the free slot once; a second draft of the same document does not consume another", async () => {
    knownIssue("WS-M", "needs the draft action driven through the UI against the scripted fake AI; then settings must show 0 of 1 left, and re-drafting the same target+type must keep it at 0 of 1");
  });
});
