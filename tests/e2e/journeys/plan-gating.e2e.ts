import { test } from "@playwright/test";
import { knownIssue } from "../helpers/known";

// E8: every gated tool and route per plan; direct API calls cannot bypass.
test.describe("plan gating per plan", () => {
  test("free plan is blocked from premium tools in the UI and via direct API calls; pro is allowed", async () => {
    knownIssue("WS-L", "needs E2E-only POST /api/e2e/set-plan (billing fake setPlan is in-process) and a gated tool reachable over HTTP");
  });
  test("budget exhausted degrades gracefully with one upgrade offer", async () => {
    knownIssue("WS-L / WS-G", "needs E2E-only usage injection");
  });
});
