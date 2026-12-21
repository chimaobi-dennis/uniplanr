import { describe, expect, it } from "vitest";
import { planChannels } from "../channels";
import { defaultContact, FREE_CHANNELS, PRO_CHANNELS } from "../harness";
import type { PhoneNumber } from "../types";

const now = new Date("2026-01-01T12:00:00Z");
const phone: PhoneNumber = { userId: "u", e164: "+2348012345678", country: "NG", verifiedAt: now, smsOptIn: true };
const base = { contact: defaultContact("u"), category: "reminder" as const, smsWorthy: true, now, phone, smsCountrySupported: true };

describe("channel selection", () => {
  it("Free = email + in-app, never SMS", () => {
    const p = planChannels({ ...base, entitlements: FREE_CHANNELS });
    expect([p.email, p.inapp, p.sms]).toEqual([true, true, false]);
    expect(p.smsBlockedBy).toBe("plan");
  });
  it("Pro/Premium = SMS + email + in-app", () => {
    const p = planChannels({ ...base, entitlements: PRO_CHANNELS });
    expect([p.email, p.inapp, p.sms]).toEqual([true, true, true]);
  });
  it.each([
    ["no phone", { phone: undefined }, "no_phone"],
    ["unverified", { phone: { ...phone, verifiedAt: undefined } }, "unverified"],
    ["not opted in", { phone: { ...phone, smsOptIn: false } }, "not_opted_in"],
    ["opted out (STOP)", { phone: { ...phone, optedOutAt: now } }, "opted_out"],
    ["country unsupported", { smsCountrySupported: false }, "country_unsupported"],
  ])("no SMS when %s", (_n, over, reason) => {
    const p = planChannels({ ...base, ...over, entitlements: PRO_CHANNELS });
    expect(p.sms).toBe(false);
    expect(p.smsBlockedBy).toBe(reason);
    expect(p.email).toBe(true);
  });
  it("no SMS once the monthly cap is used", () => {
    const p = planChannels({ ...base, entitlements: { ...PRO_CHANNELS, smsUsed: 20 } });
    expect(p.sms).toBe(false);
    expect(p.smsBlockedBy).toBe("cap_reached");
  });
  it("user can switch SMS off", () => {
    const c = defaultContact("u", { prefs: { emailEnabled: true, smsEnabled: false, inAppEnabled: true, marketingUnsubscribed: false } });
    expect(planChannels({ ...base, contact: c, entitlements: PRO_CHANNELS }).sms).toBe(false);
  });
  it("marketing never uses SMS and respects unsubscribe; transactional ignores it", () => {
    const c = defaultContact("u", { prefs: { emailEnabled: true, smsEnabled: true, inAppEnabled: true, marketingUnsubscribed: true } });
    expect(planChannels({ ...base, contact: c, category: "marketing", entitlements: PRO_CHANNELS })).toMatchObject({ email: false, sms: false });
    expect(planChannels({ ...base, contact: c, category: "transactional", entitlements: PRO_CHANNELS }).email).toBe(true);
  });
  it("defers external channels during quiet hours in the student's zone, keeps in-app immediate", () => {
    const p = planChannels({ ...base, now: new Date("2026-01-01T22:30:00Z"), entitlements: PRO_CHANNELS });
    expect(p.quietDeferred).toBe(true);
    expect(p.sendAt.toISOString()).toBe("2026-01-02T07:00:00.000Z");
    expect(p.inapp).toBe(true);
  });
});
