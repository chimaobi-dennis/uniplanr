import { test } from "@playwright/test";

// A3-A4: admin ingests a portal listing, reviews diff and anomaly flags, publishes. Needs WS-J admin + WS-D.
test.describe("admin ingest to publish", () => {
  test.fixme("ingest creates a draft with anomaly flags for seeded bad changes", async () => {});
  test.fixme("publish requires reviewer role", async () => {});
  test.fixme("published edition appears in catalogue; AI draft cannot publish by itself", async () => {});
});
