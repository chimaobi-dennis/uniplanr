import { describe, expect, it } from "vitest";
import { CouponService } from "./coupons";
import { TERMS_VERSIONS, TermsService, assertCopyCompliant, CURRENT_TERMS_VERSION } from "./terms";

describe("coupons", () => {
  const mk = async () => {
    let now = new Date("2026-03-01T00:00:00Z");
    const c = new CouponService(() => now);
    await c.upsert({ code: "welcome20", percentOff: 20, expiresAt: new Date("2026-04-01T00:00:00Z"), maxRedemptions: 2, plans: [], active: true });
    return { c, set: (d: Date) => (now = d) };
  };
  it("applies percent discount with integer minor units, case-insensitive", async () => {
    const { c } = await mk();
    expect(await c.validate(" Welcome20 ", "u1", "pro", 999)).toMatchObject({ ok: true, discountMinor: 199, totalMinor: 800 });
  });
  it("rejects unknown, expired, inactive, wrong plan", async () => {
    const { c, set } = await mk();
    expect(await c.validate("nope", "u", "pro", 100)).toMatchObject({ ok: false, reason: "unknown" });
    await c.upsert({ code: "p", percentOff: 10, expiresAt: null, maxRedemptions: null, plans: ["premium"], active: true });
    expect(await c.validate("p", "u", "pro", 100)).toMatchObject({ reason: "not_applicable" });
    await c.upsert({ code: "off", percentOff: 10, expiresAt: null, maxRedemptions: null, plans: [], active: false });
    expect(await c.validate("off", "u", "pro", 100)).toMatchObject({ reason: "inactive" });
    set(new Date("2026-04-02T00:00:00Z"));
    expect(await c.validate("welcome20", "u", "pro", 100)).toMatchObject({ reason: "expired" });
  });
  it("enforces usage caps and one use per user; redeem is idempotent per order", async () => {
    const { c } = await mk();
    expect(await c.redeem("welcome20", "u1", "o1")).toBe(true);
    expect(await c.redeem("welcome20", "u1", "o1")).toBe(true);
    expect(await c.validate("welcome20", "u1", "pro", 100)).toMatchObject({ reason: "already_used" });
    expect(await c.redeem("welcome20", "u2", "o2")).toBe(true);
    expect(await c.validate("welcome20", "u3", "pro", 100)).toMatchObject({ reason: "exhausted" });
    expect(await c.redeem("welcome20", "u3", "o3")).toBe(false);
  });
  it("rejects invalid percent", async () => {
    await expect(new CouponService().upsert({ code: "x", percentOff: 0, expiresAt: null, maxRedemptions: null, plans: [], active: true })).rejects.toThrow();
  });
});

describe("terms", () => {
  it("copy never calls payments university application fees", async () => {
    for (const v of TERMS_VERSIONS) for (const s of v.sections) assertCopyCompliant(`${s.heading} ${s.body}`);
    expect(() => assertCopyCompliant("Payments are a non-refundable application fee.")).toThrow();
    expect(() => assertCopyCompliant("We share your data with partners.")).toThrow();
  });
  it("records versioned acceptance idempotently", async () => {
    const t = new TermsService(() => new Date("2026-03-01T00:00:00Z"));
    expect(await t.hasAcceptedCurrent("u")).toBe(false);
    const a = await t.accept("u", CURRENT_TERMS_VERSION, "checkout");
    expect(await t.accept("u", CURRENT_TERMS_VERSION, "again")).toBe(a);
    expect(await t.hasAcceptedCurrent("u")).toBe(true);
    expect(await t.history("u")).toHaveLength(1);
    await expect(t.accept("u", "1999-01-01", "x")).rejects.toThrow();
  });
});
