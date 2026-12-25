import { beforeEach, describe, expect, it } from "vitest";
import { POLICIES, rateLimiter } from "@/lib/rate-limit";
import { clientIp, enforceGuestChatLimits } from "./_guest-limits";

const reset = async (ip: string) => { await rateLimiter().reset(`chatGuestIp:${ip}`); await rateLimiter().reset("chatGuestGlobal:all"); };

describe("guest chat limits", () => {
  beforeEach(async () => { await reset("1.1.1.1"); await reset("2.2.2.2"); });

  it("a caller who sends no cookie is still bounded by network address", async () => {
    for (let i = 0; i < POLICIES.chatGuestIp.limit; i++) await enforceGuestChatLimits(null, "1.1.1.1");
    await expect(enforceGuestChatLimits(null, "1.1.1.1")).rejects.toMatchObject({ code: "rate_limited" });
    await expect(enforceGuestChatLimits(null, "2.2.2.2")).resolves.toBeUndefined();
  });
  it("one guest session has a daily cap even across addresses", async () => {
    const guest = { anonymousId: `g-${Math.random()}` };
    for (let i = 0; i < POLICIES.chatGuestDay.limit; i++) { await rateLimiter().reset("chatGuestIp:1.1.1.1"); await enforceGuestChatLimits(guest, "1.1.1.1"); }
    await rateLimiter().reset("chatGuestIp:1.1.1.1");
    await expect(enforceGuestChatLimits(guest, "1.1.1.1")).rejects.toMatchObject({ code: "rate_limited" });
  });
  it("signed-in users are not limited here", async () => {
    for (let i = 0; i < POLICIES.chatGuestIp.limit + 5; i++) await enforceGuestChatLimits({ userId: "u1" }, "1.1.1.1");
  });
  it("reads the first forwarded address, and shares one bucket when there is none", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }))).toBe("9.9.9.9");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
