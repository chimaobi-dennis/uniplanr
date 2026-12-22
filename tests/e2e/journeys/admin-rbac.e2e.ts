import { test } from "@playwright/test";

// A1: every admin route/action x every role, unauthenticated, spoofed id, wrong role. Needs WS-J + WS-B.
test.describe("admin RBAC matrix", () => {
  test.fixme("unauthenticated is redirected / 401 on every admin route", async () => {});
  test.fixme("each role sees only permitted actions", async () => {});
  test.fixme("spoofed user id header or cookie is ignored", async () => {});
  test.fixme("wrong role gets 403 on mutating endpoints", async () => {});
});
