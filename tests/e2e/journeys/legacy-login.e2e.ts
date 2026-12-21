import { test } from "@playwright/test";

// T19: legacy Laravel user logs in after ETL, forced password reset. Needs WS-A ETL + WS-B.
test.describe("legacy user login", () => {
  test.fixme("migrated user signs in via reset flow", async () => {});
  test.fixme("legacy hash is not accepted directly if policy forbids", async () => {});
});
