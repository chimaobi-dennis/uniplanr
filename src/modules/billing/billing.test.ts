import { describe, expect, it } from "vitest";
import { createFakeBilling } from "./testing";
import type { PlanKey } from "./types";

const T = { type: "program_edition", id: "pe1" } as const;
const S = { type: "scholarship_edition", id: "se1" } as const;

function fixed() {
  let now = new Date("2026-03-10T12:00:00Z");
  const fake = createFakeBilling({ now: () => now });
  return { ...fake, advance: (ms: number) => (now = new Date(now.getTime() + ms)), set: (d: Date) => (now = d) };
}

describe.each<PlanKey>(["free", "pro", "premium"])("entitlements: %s", (plan) => {
  it("maps plan config to features, limits and channels", async () => {
    const f = fixed();
    await f.setPlan("u", plan);
    const e = await f.billing.getEntitlements("u");
    expect(e.plan).toBe(plan);
    expect(e.features.scholarshipMatching).toBe(plan !== "free");
    expect(e.features.aiDocuments).toBe(true); // Free has its one starter document; the limit, not this flag, is what runs out
    expect(e.features.advisor).toBe(plan === "premium");
    expect(e.channels.sms).toBe(plan !== "free");
    expect(e.channels.email && e.channels.inApp).toBe(true);
    expect(e.documents.limit).toBe({ free: 1, pro: 8, premium: null }[plan]);
  });
  it("requireFeature returns an upgrade hint, never data, when off", async () => {
    const f = fixed();
    await f.setPlan("u", plan);
    const r = await f.billing.requireFeature("u", "scholarshipMatching");
    expect(r.ok).toBe(plan !== "free");
    if (!r.ok) expect(r.upgrade).toMatchObject({ requiredPlan: "pro", ctaHref: "/upgrade" });
    const a = await f.billing.requireFeature("u", "advisor");
    expect(a.ok).toBe(plan === "premium");
    if (!a.ok) expect(a.upgrade.requiredPlan).toBe("premium");
  });
});

describe("AI budget", () => {
  it("degrades only after the budget is exhausted and offers an upgrade once", async () => {
    const f = fixed();
    expect(await f.billing.checkBudget("u", 1000)).toEqual({ allowed: true, degrade: false, upgradeOffer: null });
    await f.exhaustBudget("u");
    const first = await f.billing.checkBudget("u");
    expect(first).toMatchObject({ allowed: false, degrade: true, upgradeOffer: { requiredPlan: "pro" } });
    const second = await f.billing.checkBudget("u");
    expect(second).toMatchObject({ allowed: false, degrade: true, upgradeOffer: null });
  });
  it("lets the call that crosses the line complete (no mid-answer cutoff)", async () => {
    const f = fixed();
    const e = await f.billing.getEntitlements("u");
    await f.billing.recordUsage({ ref: "a", userId: "u", kind: "llm", feature: "chat.main", costMicroUsd: e.aiBudget.limitMicroUsd - 10 });
    expect((await f.billing.checkBudget("u", 5_000_000)).allowed).toBe(true);
  });
  it("resets next month and offers again in the new period", async () => {
    const f = fixed();
    await f.exhaustBudget("u");
    await f.billing.checkBudget("u");
    f.set(new Date("2026-04-02T00:00:00Z"));
    expect((await f.billing.checkBudget("u")).allowed).toBe(true);
    await f.exhaustBudget("u");
    expect((await f.billing.checkBudget("u")).upgradeOffer).not.toBeNull();
  });
  it("premium gets no upgrade offer; open access mode never degrades", async () => {
    const f = fixed();
    await f.setPlan("p", "premium");
    await f.exhaustBudget("p");
    expect(await f.billing.checkBudget("p")).toEqual({ allowed: false, degrade: true, upgradeOffer: null });
    f.setAiAccessMode("open");
    expect((await f.billing.checkBudget("p")).allowed).toBe(true);
  });
  it("recordUsage is idempotent by ref and snapshots the plan", async () => {
    const f = fixed();
    await f.setPlan("u", "pro");
    const a = await f.billing.recordUsage({ ref: "r1", userId: "u", kind: "llm", feature: "chat.main", costMicroUsd: 100, tokensIn: 10, tokensOut: 5 });
    const b = await f.billing.recordUsage({ ref: "r1", userId: "u", kind: "llm", feature: "chat.main", costMicroUsd: 100 });
    expect(a?.plan).toBe("pro");
    expect(b).toBeNull();
    expect((await f.billing.getEntitlements("u")).aiBudget.usedMicroUsd).toBe(100);
  });
  it("entitlement changes are visible immediately after activation", async () => {
    const f = fixed();
    expect((await f.billing.getEntitlements("u")).plan).toBe("free");
    await f.billing.activateSubscription({ userId: "u", plan: "pro", periodKind: "monthly" });
    expect((await f.billing.getEntitlements("u")).plan).toBe("pro");
  });
});

describe("SMS", () => {
  it("counts units idempotently, enforces the cap, falls back to email", async () => {
    const f = fixed();
    expect(await f.billing.canSendSms("u")).toBe(false);
    await f.setPlan("u", "pro");
    const cap = (await f.billing.getEntitlements("u")).channels.smsMonthlyCap;
    for (let i = 0; i < cap; i++) {
      expect(await f.billing.canSendSms("u")).toBe(true);
      await f.billing.recordUsage({ ref: `m${i}`, userId: "u", kind: "sms", feature: "sms.reminder", units: 1, costMicroUsd: 40_000, country: "NG" });
    }
    await f.billing.recordUsage({ ref: "m0", userId: "u", kind: "sms", feature: "sms.reminder", units: 1, costMicroUsd: 40_000 });
    const e = await f.billing.getEntitlements("u");
    expect(e.channels.smsUsed).toBe(cap);
    expect(await f.billing.canSendSms("u")).toBe(false);
    expect(e.aiBudget.usedMicroUsd).toBe(0);
  });
});

describe("document slots", () => {
  it("consumes on first draft, idempotent per (target, docType)", async () => {
    const f = fixed();
    await f.setPlan("u", "pro");
    const a = await f.billing.consumeDocumentSlot("u", T, "sop");
    const b = await f.billing.consumeDocumentSlot("u", T, "sop");
    expect(a).toMatchObject({ ok: true, alreadyConsumed: false, remaining: 7 });
    expect(b).toMatchObject({ ok: true, alreadyConsumed: true, remaining: 7 });
    expect((await f.billing.consumeDocumentSlot("u", T, "cv")).remaining).toBe(6);
    expect((await f.billing.consumeDocumentSlot("u", S, "sop")).remaining).toBe(5);
  });
  it("is atomic under concurrent calls", async () => {
    const f = fixed();
    const res = await Promise.all(Array.from({ length: 5 }, () => f.billing.consumeDocumentSlot("u", T, "sop")));
    expect(res.filter((r) => r.ok && !r.alreadyConsumed)).toHaveLength(1);
    const many = await Promise.all(Array.from({ length: 6 }, (_, i) => f.billing.consumeDocumentSlot("u", { type: "program_edition", id: `x${i}` }, "sop")));
    expect(many.filter((r) => r.ok && !r.alreadyConsumed).length).toBeLessThanOrEqual(1); // free has 1 and one is used
  });
  it("free gets a single starter document; limit reached afterwards but existing slot stays usable", async () => {
    const f = fixed();
    expect((await f.billing.consumeDocumentSlot("u", T, "sop")).ok).toBe(true);
    expect(await f.billing.consumeDocumentSlot("u", T, "cv")).toMatchObject({ ok: false, reason: "limit_reached" });
    expect((await f.billing.consumeDocumentSlot("u", T, "sop")).ok).toBe(true);
  });
  it("pro limit renews with a new period; premium is unlimited", async () => {
    const f = fixed();
    await f.setPlan("u", "pro");
    for (let i = 0; i < 8; i++) await f.billing.consumeDocumentSlot("u", { type: "program_edition", id: `p${i}` }, "sop");
    expect(await f.billing.consumeDocumentSlot("u", T, "cv")).toMatchObject({ ok: false, reason: "limit_reached" });
    f.advance(31 * 86_400_000); // subscription lapsed -> free lifetime window already used
    await f.billing.activateSubscription({ userId: "u", plan: "pro", periodKind: "monthly" });
    expect((await f.billing.getEntitlements("u")).documents.used).toBe(0);
    expect((await f.billing.consumeDocumentSlot("u", T, "cv")).ok).toBe(true);
    await f.setPlan("p", "premium");
    for (let i = 0; i < 30; i++) expect((await f.billing.consumeDocumentSlot("p", { type: "program_edition", id: `p${i}` }, "sop")).ok).toBe(true);
    expect((await f.billing.getEntitlements("p")).documents.remaining).toBeNull();
  });
  it("revisions are limited per document", async () => {
    const f = fixed();
    await f.setPlan("u", "pro");
    expect(await f.billing.consumeRevision("u", T, "sop")).toMatchObject({ ok: false, reason: "no_slot" });
    await f.billing.consumeDocumentSlot("u", T, "sop");
    for (let i = 0; i < 3; i++) expect((await f.billing.consumeRevision("u", T, "sop")).ok).toBe(true);
    expect(await f.billing.consumeRevision("u", T, "sop")).toMatchObject({ ok: false, reason: "revisions_exhausted" });
  });
  it("admin grant adds slots (legacy compensation)", async () => {
    const f = fixed();
    await f.billing.grantDocuments("u", 3);
    expect((await f.billing.getEntitlements("u")).documents.limit).toBe(4);
  });
});

describe("subscriptions", () => {
  it("replayed activation for the same order does not extend access", async () => {
    const f = fixed();
    const a = await f.billing.activateSubscription({ userId: "u", plan: "pro", periodKind: "season_pass", orderId: "o1" });
    f.advance(86_400_000);
    const b = await f.billing.activateSubscription({ userId: "u", plan: "pro", periodKind: "season_pass", orderId: "o1" });
    expect(b.id).toBe(a.id);
  });
  it("highest active plan wins; expired subscriptions fall back to free; refunds revoke", async () => {
    const f = fixed();
    await f.billing.activateSubscription({ userId: "u", plan: "pro", periodKind: "monthly", orderId: "o1" });
    await f.billing.activateSubscription({ userId: "u", plan: "premium", periodKind: "monthly", orderId: "o2" });
    expect((await f.billing.getEntitlements("u")).plan).toBe("premium");
    await f.billing.revokeSubscriptionForOrder("u", "o2");
    expect((await f.billing.getEntitlements("u")).plan).toBe("pro");
    f.advance(40 * 86_400_000);
    expect((await f.billing.getEntitlements("u")).plan).toBe("free");
  });
  it("cost summary groups by plan, user, feature and kind", async () => {
    const f = fixed();
    await f.billing.recordUsage({ ref: "1", userId: "a", kind: "llm", feature: "chat.main", costMicroUsd: 10 });
    await f.billing.recordUsage({ ref: "2", userId: "b", kind: "sms", feature: "sms.reminder", costMicroUsd: 30 });
    const s = await f.billing.costSummary(new Date("2026-01-01"), new Date("2027-01-01"));
    expect(s.totalMicroUsd).toBe(40);
    expect(s.byKind.sms.costMicroUsd).toBe(30);
    expect(s.byPlan.free.calls).toBe(2);
  });
});

import { createBudgetPort } from "./budget-port";
describe("gateway budget port", () => {
  it("maps gateway usage onto billing and degrades when exhausted", async () => {
    const f = fixed();
    const port = createBudgetPort(f.billing);
    expect(await port.checkBudget({ userId: null, plan: "free", taskKey: "chat.main", estimatedCostMicroUsd: 1 })).toEqual({ allowed: true });
    await port.recordUsage({ id: "c1", at: new Date("2026-03-10T12:00:00Z"), taskKey: "chat.main", modelId: "m", providerId: "p", userId: "u", plan: "free", inputTokens: 5, outputTokens: 5, costMicroUsd: 600_000, latencyMs: 10, success: true, fallbackUsed: false });
    await port.recordUsage({ id: "c1", at: new Date(), taskKey: "chat.main", modelId: "m", providerId: "p", userId: "u", plan: "free", inputTokens: 5, outputTokens: 5, costMicroUsd: 600_000, latencyMs: 10, success: true, fallbackUsed: false });
    const r = await port.checkBudget({ userId: "u", plan: "free", taskKey: "chat.main", estimatedCostMicroUsd: 1 });
    expect(r.allowed).toBe(false);
    expect((await f.billing.getEntitlements("u")).aiBudget.usedMicroUsd).toBe(600_000);
  });
});

import { BillingAdmin } from "./admin";
describe("admin facade", () => {
  it("validates plan edits and grants plan time / documents", async () => {
    const f = fixed();
    const admin = new BillingAdmin({ billing: f.billing, catalog: f.catalog, orders: undefined as never, providers: undefined as never, adapters: async () => ({}) });
    await admin.updatePlan("pro", { documents: { limit: 12, revisionsPerDocument: 3 } });
    await f.setPlan("u", "pro");
    expect((await f.billing.getEntitlements("u")).documents.limit).toBe(12);
    await expect(admin.updatePlan("pro", { smsMonthlyCap: -1 })).rejects.toThrow();
    await admin.grantPlanTime("g", "premium", 30);
    expect((await f.billing.getEntitlements("g")).plan).toBe("premium");
    await expect(admin.grantDocumentSlots("g", 0)).rejects.toThrow();
  });
});
