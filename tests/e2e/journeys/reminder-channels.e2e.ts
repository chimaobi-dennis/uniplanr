import { test } from "@playwright/test";
import { knownIssue } from "../helpers/known";

// T15: channel per plan, SMS only when verified and opted in, STOP, caps, email fallback, no duplicates.
test.describe("reminder channels", () => {
  test("free gets email only; SMS needs a verified number and opt-in; STOP opts out", async () => {
    knownIssue("WS-K / WS-L", "UI half is covered in student.e2e.ts (SMS disabled on free); delivery needs an E2E outbox route for notifications (GET /api/e2e/notifications) and set-plan");
  });
  test("deadline change reschedules without duplicates", async () => {
    knownIssue("WS-K", "needs MODULE_FAKE_NOW clock control plus the notifications outbox route");
  });
});
