import { test } from "@playwright/test";

// T15: channel per plan, SMS only when verified and opted in, STOP, caps, email fallback, no duplicates. Needs WS-K.
test.describe("reminder channels", () => {
  test.fixme("free gets email only", async () => {});
  test.fixme("SMS requires verified number and opt-in", async () => {});
  test.fixme("STOP opts out", async () => {});
  test.fixme("deadline change reschedules without duplicates", async () => {});
});
