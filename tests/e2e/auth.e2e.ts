import { expect, test } from "@playwright/test";
import { STRONG_PASSWORD, uniqueEmail } from "./helpers/env";
import { seedUser, waitForMail } from "./helpers/auth";
import { knownIssue } from "./helpers/known";

test.describe("accounts (MODULE_ACCOUNTS=real, in-memory store)", () => {
  test("register with email and password, verify through the mailed link, then sign in", async ({ page, request }) => {
    const email = uniqueEmail("reg");
    await page.goto("/register");
    await page.getByLabel("Name").fill("Eva Tester");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(STRONG_PASSWORD);
    await page.getByLabel(/I accept the terms/).check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/verify/);

    const mail = await waitForMail(request, email, "verify_email");
    const link = String(mail.data.verifyUrl ?? "");
    expect(link, "verify mail carries a link").toContain("/verify");
    const u = new URL(link); // APP_URL may point at another port; only path+query matter
    await page.goto(u.pathname + u.search);
    await page.getByRole("button", { name: /verify|confirm/i }).click();
    await expect(page.getByText(/verified|thank|you can now/i).first()).toBeVisible();

    await page.goto("/login");
    await page.getByLabel("Email").first().fill(email);
    await page.getByLabel("Password").fill(STRONG_PASSWORD);
    await page.getByRole("button", { name: /^log in$/i }).click();
    await expect(page).not.toHaveURL(/\/login/);
  });

  test("wrong password shows one generic error and no session", async ({ page, request }) => {
    knownIssue("WS-B", "(auth)/actions.ts msgOf() uses `e instanceof AppError`, which is false across Next bundle layers; the user sees 'Something went wrong' instead of 'Incorrect email or password' (use a code/brand check)");
    const email = uniqueEmail("bad");
    await seedUser(request, { email, password: STRONG_PASSWORD });
    await page.goto("/login");
    await page.getByLabel("Email").first().fill(email);
    await page.getByLabel("Password").fill("not-the-password-1");
    await page.getByRole("button", { name: /^log in$/i }).click();
    await expect(page.getByText("Incorrect email or password")).toBeVisible();
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  });

  test("a seeded user signs in and lands on their dashboard via ?next", async ({ page, request }) => {
    const email = uniqueEmail("in");
    await seedUser(request, { email, password: STRONG_PASSWORD });
    await page.goto("/login?next=%2Fdashboard");
    await page.getByLabel("Email").first().fill(email);
    await page.getByLabel("Password").fill(STRONG_PASSWORD);
    await page.getByRole("button", { name: /^log in$/i }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText(/Your plan starts in the chat/)).toBeVisible();
  });

  test("open-redirect: ?next to another origin is ignored", async ({ page, request }) => {
    const email = uniqueEmail("redir");
    await seedUser(request, { email, password: STRONG_PASSWORD });
    await page.goto("/login?next=https%3A%2F%2Fevil.example%2Fx");
    await page.getByLabel("Email").first().fill(email);
    await page.getByLabel("Password").fill(STRONG_PASSWORD);
    await page.getByRole("button", { name: /^log in$/i }).click();
    await page.waitForLoadState("networkidle");
    expect(new URL(page.url()).hostname).not.toBe("evil.example");
  });

  test("protected pages redirect an anonymous visitor to login and remember the target", async ({ page }) => {
    for (const path of ["/dashboard", "/plan", "/settings", "/documents"]) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path).replace(/%/g, "%")}`));
    }
  });

  test("password reset mail is sent without revealing whether the address exists", async ({ page, request }) => {
    const email = uniqueEmail("rst");
    await seedUser(request, { email, password: STRONG_PASSWORD });
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: /send|reset|link/i }).click();
    const a = await page.locator("main").innerText();
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(uniqueEmail("nobody"));
    await page.getByRole("button", { name: /send|reset|link/i }).click();
    const b = await page.locator("main").innerText();
    expect(b.replace(/\s+/g, " ")).toBe(a.replace(/\s+/g, " "));
    await waitForMail(request, email, "password_reset");
  });
});
