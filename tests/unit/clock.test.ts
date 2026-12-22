import { expect, it } from "vitest";
import { buildProfile, createClock, resetBuilderSequence } from "../utils";

it("clock is deterministic", () => {
  const c = createClock("2026-02-01T00:00:00Z");
  c.advanceDays(2);
  expect(c.now().toISOString()).toBe("2026-02-03T00:00:00.000Z");
});
it("builders produce stable synthetic ids", () => {
  resetBuilderSequence();
  expect(buildProfile().id).toBe("profile-0001");
  expect(buildProfile({ personal: { nationality: "GH" } }).personal.nationality).toBe("GH");
});
