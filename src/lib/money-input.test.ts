import { describe, expect, it } from "vitest";
import { majorToMinor, microToUsd, usdMicroField, usdToMicro, majorMinorField } from "./money-input";

describe("money typed as plain dollars", () => {
  it("the owner's prices: 0.10 and 0.50 USD per million tokens", () => {
    expect(usdToMicro("0.10")).toBe(100_000);
    expect(usdToMicro("0.50")).toBe(500_000);
    expect(usdToMicro("0.5")).toBe(500_000);
    expect(usdToMicro("15")).toBe(15_000_000);
    expect(usdToMicro("0.000001")).toBe(1);
    expect(usdToMicro("1.1")).toBe(1_100_000); // no float drift
  });
  it("validates with a helpful message", () => {
    const f = usdMicroField("input price");
    expect(f.parse("0.10")).toBe(100_000);
    expect(f.safeParse("0.1234567").success).toBe(false);
    expect(f.safeParse("-1").success).toBe(false);
    const bad = f.safeParse("abc");
    expect(!bad.success && bad.error.issues[0]!.message).toContain("for example 0.10");
  });
  it("minor units", () => {
    expect(majorToMinor("49.99")).toBe(4999);
    expect(majorMinorField().parse("5")).toBe(500);
    expect(majorMinorField().safeParse("5.123").success).toBe(false);
  });
  it("shows stored values back as dollars", () => {
    expect(microToUsd(100_000)).toBe("0.1");
    expect(microToUsd(15_000_000)).toBe("15");
  });
});
