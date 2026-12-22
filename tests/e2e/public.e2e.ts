import { expect, test } from "@playwright/test";
import { PROGRAMME } from "./helpers/env";
import { knownIssue } from "./helpers/known";
import { crawlForLegacyLinks } from "./helpers/legacy";

test.describe("public catalogue", () => {
  test("home page renders with a primary call to action", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("main")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("programme list links to a programme page with dates, tuition and requirements", async ({ page }) => {
    knownIssue("WS-H", "programme card <li> lacks `relative`, so the stretched link overlay is mispositioned and clicks hit another card");
    await page.goto("/programs");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/programmes/i);
    await page.getByRole("link", { name: new RegExp(PROGRAMME.name.replace(/[()]/g, "\\$&")) }).first().click();
    await expect(page).toHaveURL(new RegExp(`/programs/${PROGRAMME.slug}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(PROGRAMME.name);
    await expect(page.getByText("Key dates")).toBeVisible();
    await expect(page.getByText("Tuition and fees")).toBeVisible();
    await expect(page.getByText("Admission requirements")).toBeVisible();
    // deadlines are shown in the university's time zone, never the visitor's
    await expect(page.getByText("Europe/Stockholm").first()).toBeVisible();
  });

  test("unknown programme is a 404, not a crash", async ({ page }) => {
    const res = await page.goto("/programs/does-not-exist");
    expect(res?.status()).toBe(404);
  });

  test("no page links to the legacy uniplanr.com app (crawl of internal pages)", async ({ page }) => {
    knownIssue("WS-C", "src/lib/links.ts header/footer still link to https://uniplanr.com/... (community, partners, blog, get started, privacy, terms, study destinations)");
    test.setTimeout(240_000);
    const { visited, legacy, broken } = await crawlForLegacyLinks(page, ["/", "/programs", `/programs/${PROGRAMME.slug}`, "/login", "/register", "/start", "/contact", "/legal/privacy", "/legal/terms", "/partnerships", "/universities", "/study-destinations"]);
    expect(visited.length, "crawl reached a meaningful number of pages").toBeGreaterThan(8);
    expect(legacy, "links to uniplanr.com").toEqual([]);
    expect(broken, "internal links that 4xx/5xx").toEqual([]);
  });
});
