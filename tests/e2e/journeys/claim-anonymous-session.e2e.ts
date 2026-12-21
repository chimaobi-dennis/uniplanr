import { test } from "@playwright/test";

// Anonymous chat session is claimed on sign-up with no data loss. Needs WS-B + WS-G.
test.describe("claim anonymous session", () => {
  test.fixme("profile and plan from anonymous session attach to new account", async () => {});
  test.fixme("claiming another visitor's session id is rejected", async () => {});
});
