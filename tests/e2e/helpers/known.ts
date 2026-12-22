import { test } from "@playwright/test";

/** E2E_STRICT=1 runs known-issue tests as real tests (use to confirm a fix or in the nightly run). */
export const STRICT = process.env.E2E_STRICT === "1";

/**
 * Mark the enclosing test as a known defect owned by another workstream. Skipped by default (reported as "fixme"),
 * runs when E2E_STRICT=1. Keep the assertion in the test body: it is the acceptance check for the fix. Tracked in docs/QA.md.
 * Call as the first statement of the test body.
 */
export function knownIssue(owner: string, summary: string) {
  test.fixme(!STRICT, `[${owner}] ${summary}`);
}
