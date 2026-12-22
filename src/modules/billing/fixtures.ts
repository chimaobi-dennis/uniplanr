import type { Entitlements, Plan, PlanKey } from "@/contracts";

const reset = "2027-01-01T00:00:00Z";
export function fixtureEntitlements(userId: string, plan: PlanKey = "free"): Entitlements {
  const pro = plan !== "free";
  const premium = plan === "premium";
  const limit = premium ? 2_000_000 : pro ? 800_000 : 150_000;
  return {
    userId, plan, periodEndsAt: pro ? "2027-12-31T23:59:59Z" : null, aiAccessMode: "limited",
    features: { scholarshipMatching: pro, aiDocuments: true, advisor: premium, documentReview: premium },
    aiBudget: { limitMicroUsd: limit, usedMicroUsd: 0, remainingMicroUsd: limit, resetsAt: reset, exhausted: false },
    documents: { limit: premium ? null : pro ? 3 : 1, used: 0, remaining: premium ? null : pro ? 3 : 1, resetsAt: reset, revisionsPerDocument: premium ? 10 : pro ? 3 : 1 },
    channels: { email: true, inApp: true, sms: pro, smsMonthlyCap: premium ? 60 : pro ? 20 : 0, smsUsed: 0, smsResetsAt: reset },
  };
}
export const fixturePlans: Plan[] = (["free", "pro", "premium"] as const).map((key) => {
  const e = fixtureEntitlements("plan", key);
  return {
    key, name: key[0].toUpperCase() + key.slice(1), prices: key === "free" ? [] : [{ period: "monthly", price: { amountMinor: key === "pro" ? 1900 : 9900, currency: "USD" } }],
    features: e.features,
    limits: { documentsPerPeriod: e.documents.limit, revisionsPerDocument: e.documents.revisionsPerDocument, aiBudgetMicroUsd: e.aiBudget.limitMicroUsd, smsMonthlyCap: e.channels.smsMonthlyCap },
  };
});
