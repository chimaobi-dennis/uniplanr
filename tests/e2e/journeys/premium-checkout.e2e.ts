import { test } from "@playwright/test";
import { knownIssue } from "../helpers/known";

// T21/A16: premium checkout per provider, webhook idempotency.
test.describe("premium checkout", () => {
  test("student upgrades via Paystack test mode and entitlements change", async () => {
    knownIssue("WS-L", "no /pricing page or checkout route on any merged branch; billing fake createCheckout returns a canned URL");
  });
  test("duplicate webhook does not double-grant; failed payment leaves the plan unchanged", async () => {
    knownIssue("WS-L", "webhook routes (/api/webhooks/<provider>) not merged; unit-level coverage lives in WS-L tests");
  });
});
