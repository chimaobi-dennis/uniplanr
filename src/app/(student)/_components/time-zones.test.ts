import { describe, expect, it } from "vitest";
import { timeZoneOptions } from "./time-zones";

describe("timeZoneOptions", () => {
  it("lists IANA zones plus UTC, without duplicates", () => {
    const values = timeZoneOptions().map((o) => o.value);
    expect(values).toContain("UTC");
    expect(values).toContain("Africa/Lagos");
    expect(new Set(values).size).toBe(values.length);
  });
  it("keeps a saved value that is not in the list selectable", () => {
    expect(timeZoneOptions("Mars/Olympus_Mons").some((o) => o.value === "Mars/Olympus_Mons")).toBe(true);
    expect(timeZoneOptions(null).some((o) => o.value === "")).toBe(false);
  });
});
