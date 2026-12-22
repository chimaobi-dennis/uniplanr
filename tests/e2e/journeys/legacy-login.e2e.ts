import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";
import { seedUser } from "../helpers/auth";
import { uniqueEmail } from "../helpers/env";

// T19: a legacy Laravel user logs in after the ETL with the old password.
test.describe("legacy user login", () => {
  test("a migrated user ($2y$ bcrypt hash) signs in with the old password", async ({ page, request }) => {
    const email = uniqueEmail("legacy");
    const plain = "Old-Laravel-Pass-42";
    const legacyHash = bcrypt.hashSync(plain, 10).replace(/^\$2[aby]\$/, "$2y$"); // PHP's $2y$ is bcrypt-compatible
    await seedUser(request, { email, legacyHash, verified: true });
    await page.goto("/login");
    await page.getByLabel("Email").first().fill(email);
    await page.getByLabel("Password").fill(plain);
    await page.getByRole("button", { name: /^log in$/i }).click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/settings$/);
  });

  test("the wrong password is refused for a legacy hash", async ({ page, request }) => {
    const email = uniqueEmail("legacy2");
    const legacyHash = bcrypt.hashSync("Old-Laravel-Pass-42", 10).replace(/^\$2[aby]\$/, "$2y$");
    await seedUser(request, { email, legacyHash, verified: true });
    await page.goto("/login");
    await page.getByLabel("Email").first().fill(email);
    await page.getByLabel("Password").fill("Different-Pass-99");
    await page.getByRole("button", { name: /^log in$/i }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});
