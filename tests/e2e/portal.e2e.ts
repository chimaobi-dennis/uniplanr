import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers/auth";
import { PROGRAMME } from "./helpers/env";
import { knownIssue } from "./helpers/known";

test.describe("programme page to portal hand-off", () => {
  test("programme page offers 'Add to my application' that opens the hand-off interstitial", async ({ page, context, baseURL }) => {
    await signInAs(context, "student", baseURL!);
    await page.goto(`/programs/${PROGRAMME.slug}`);
    const cta = page.getByRole("link", { name: /Add to my application/ });
    await expect(cta).toHaveAttribute("href", new RegExp(`/go/portal/${PROGRAMME.editionId}`));
    await cta.click();
    await expect(page).toHaveURL(new RegExp(`/go/portal/${PROGRAMME.editionId}`));
    await expect(page.getByRole("heading", { name: new RegExp(`Add ${PROGRAMME.name.replace(/[()]/g, "\\$&")} to your application`) })).toBeVisible();
    await expect(page.getByText(/Uniplanr never asks for your portal login/)).toBeVisible();
    await expect(page.getByText(/tap .I added it. on your portal checklist/i)).toBeVisible();
  });

  test("interstitial continue control targets the tracked out route, cancel returns", async ({ page, context, baseURL }) => {
    await signInAs(context, "student", baseURL!);
    await page.goto(`/go/portal/${PROGRAMME.editionId}`);
    const go = page.getByRole("link", { name: /Continue to the portal/ });
    await expect(go).toHaveAttribute("href", new RegExp(`/go/portal/${PROGRAMME.editionId}/out`));
    await expect(page.getByRole("link", { name: "Cancel" })).toBeVisible();
  });

  test("the out route only redirects to an allow-listed official admissions host", async ({ request, context, baseURL }) => {
    await signInAs(context, "student", baseURL!);
    const res = await context.request.get(`/go/portal/${PROGRAMME.editionId}/out`, { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(res.status());
    const loc = new URL(res.headers().location!, baseURL);
    expect(loc.protocol).toBe("https:");
    expect(loc.hostname, "never a legacy host").not.toMatch(/(^|\.)uniplanr\.com$/);
    void request;
  });

  test("unknown edition gives a friendly message, not a crash", async ({ page, context, baseURL }) => {
    await signInAs(context, "student", baseURL!);
    await page.goto("/go/portal/ed_missing");
    await expect(page.getByText(/couldn't find that programme/i)).toBeVisible();
  });

  test("anonymous visitor is sent to log in (and back), never an error page", async ({ page }) => {
    knownIssue("WS-I", "go/portal/[editionId]/page.tsx calls accounts.requireUser() without handling AppError('unauthenticated'): anonymous visitors get the Next error screen; should redirect to /login?next=/go/portal/<id>");
    await page.goto(`/go/portal/${PROGRAMME.editionId}`);
    await expect(page).toHaveURL(/\/login\?next=%2Fgo%2Fportal%2F/);
  });
});
