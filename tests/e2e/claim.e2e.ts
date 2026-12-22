import { expect, test } from "@playwright/test";
import { STRONG_PASSWORD, uniqueEmail } from "./helpers/env";
import { seedUser } from "./helpers/auth";
import { knownIssue } from "./helpers/known";

// Anonymous chat session is claimed on sign-up or login with no data loss (WS-B claimSession + WS-G claimConversations).
test.describe("claim an anonymous session", () => {
  test("a guest chat survives registering and logging in", async ({ page, request }) => {
    knownIssue("WS-0", "start-up wiring: nobody calls getAccounts().registerParticipant(chat claim) yet (WS-B 'Integration asks'); chat history stays under the guest id");
    const email = uniqueEmail("claim");
    await seedUser(request, { email, password: STRONG_PASSWORD });
    await page.goto("/start");
    await page.getByLabel("Message Uniplanr").fill("Remember this before I sign in");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(/Uniplanr never submits/)).toBeVisible();
    await page.goto("/login");
    await page.getByLabel("Email").first().fill(email);
    await page.getByLabel("Password").fill(STRONG_PASSWORD);
    await page.getByRole("button", { name: /^log in$/i }).click();
    await page.goto("/chats");
    await expect(page.getByRole("link", { name: /conversation|remember/i }).first()).toBeVisible();
  });

  test("a second browser with another guest id cannot claim someone else's chat", async () => {
    knownIssue("WS-B / WS-G", "needs registered chat participant plus an API that exposes claim results; assert the stranger's account has no conversation");
  });
});
