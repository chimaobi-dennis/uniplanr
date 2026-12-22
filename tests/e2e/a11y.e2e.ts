import { test } from "@playwright/test";
import { expectNoA11yViolations } from "./helpers/a11y";
import { PROGRAMME } from "./helpers/env";

// axe (WCAG 2.1 A/AA), serious+critical only. Public pages anonymous; see student.e2e.ts / admin.e2e.ts for signed-in pages.
const PUBLIC = ["/", "/programs", `/programs/${PROGRAMME.slug}`, "/login", "/register", "/forgot-password", "/start"];

for (const path of PUBLIC) {
  test(`axe: ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expectNoA11yViolations(page);
  });
}
