import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./helpers/a11y";
import { knownIssue } from "./helpers/known";

test.describe("cookie consent banner", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("first visit shows an equal-weight Accept / Decline and loads no analytics before a choice", async ({ page }) => {
    const hosts: string[] = [];
    page.on("request", (r) => hosts.push(new URL(r.url()).hostname));
    await page.goto("/");
    const banner = page.getByRole("region", { name: "Cookie consent" });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole("button", { name: "Decline" })).toBeVisible();
    await expect(banner.getByRole("button", { name: "Accept analytics" })).toBeVisible();
    expect(hosts.filter((h) => /posthog|google-analytics|googletagmanager|sentry/.test(h))).toEqual([]);
  });

  test("declining hides the banner and the choice persists across pages", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Decline" }).click();
    await expect(page.getByRole("region", { name: "Cookie consent" })).toHaveCount(0);
    await page.goto("/programs");
    await expect(page.getByRole("region", { name: "Cookie consent" })).toHaveCount(0);
  });

  test("the banner does not cover the chat input and Send button", async ({ page }) => {
    knownIssue("WS-C", "fixed consent banner intercepts pointer events on /start (Send button unreachable until a choice is made, worst at 375px)");
    await page.goto("/start");
    await page.getByLabel("Message Uniplanr").fill("hello");
    await page.getByRole("button", { name: "Send" }).click({ timeout: 3000 });
  });

  test("axe with the banner open", async ({ page }) => {
    await page.goto("/");
    await expectNoA11yViolations(page);
  });
});
