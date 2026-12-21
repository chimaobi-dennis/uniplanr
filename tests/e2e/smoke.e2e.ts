import { expect, test } from "@playwright/test";
import { expectNoA11yViolations } from "./helpers/a11y";

test("home page renders", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const res = await page.goto("/");
  expect(res?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("main")).toBeVisible();
  expect(errors).toEqual([]);
});

test("home page has no horizontal overflow", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test.fixme("home page passes axe (serious/critical)", async ({ page }) => {
  // Enable once WS-C design system lands; currently documents the gate.
  await page.goto("/");
  await expectNoA11yViolations(page);
});
