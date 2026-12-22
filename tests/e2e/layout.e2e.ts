import { expect, test } from "@playwright/test";
import { PROGRAMME } from "./helpers/env";

// Runs in both the mobile (375) and desktop (1280) projects.
const PAGES = ["/", "/programs", `/programs/${PROGRAMME.slug}`, "/login", "/register", "/start"];

for (const path of PAGES) {
  test(`${path}: no horizontal overflow and a visible main landmark`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("main")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, "horizontal scroll").toBeLessThanOrEqual(0);
  });
}

test("primary navigation is reachable (menu button on mobile, links on desktop)", async ({ page }, info) => {
  await page.goto("/");
  if (info.project.name === "mobile") {
    expect(page.viewportSize()?.width).toBe(375);
    await page.getByRole("button", { name: "Open menu" }).click();
  }
  await expect(page.getByRole("link", { name: /^programs$/i }).first()).toBeVisible();
});
