import type { PlanCatalog, PriceTier } from "./types";

/** Plan config as data. Admin edits replace this via a PlanCatalogRepository. Numbers are launch defaults (owner to confirm). */
export const DEFAULT_PLAN_CATALOG: PlanCatalog = {
  aiAccessMode: "limited",
  plans: {
    free: {
      key: "free",
      name: "Free",
      documents: { limit: 1, revisionsPerDocument: 1, lifetime: true },
      smsMonthlyCap: 0,
      aiBudgetMicroUsd: 500_000, // $0.50 / month
      features: { scholarshipMatching: false, aiDocuments: true, advisor: false, documentReview: false }, // aiDocuments = at least one AI document available: Free has the one lifetime starter document (plan section 4.1)
    },
    pro: {
      key: "pro",
      name: "Pro",
      documents: { limit: 8, revisionsPerDocument: 3 },
      smsMonthlyCap: 20,
      aiBudgetMicroUsd: 4_000_000,
      features: { scholarshipMatching: true, aiDocuments: true, advisor: false, documentReview: false },
    },
    premium: {
      key: "premium",
      name: "Premium",
      documents: { limit: null, revisionsPerDocument: 10 },
      smsMonthlyCap: 60,
      aiBudgetMicroUsd: 12_000_000,
      features: { scholarshipMatching: true, aiDocuments: true, advisor: true, documentReview: true },
    },
  },
  tiers: [
    {
      key: "ng",
      currency: "NGN",
      countries: ["NG"],
      prices: { pro: { monthly: 800_000, season: 2_500_000 }, premium: { monthly: 2_400_000, season: 7_500_000 } },
    },
    {
      key: "global",
      currency: "USD",
      countries: [],
      prices: { pro: { monthly: 900, season: 2_500 }, premium: { monthly: 2_900, season: 7_900 } },
    },
  ],
};

/** Pick the regional price tier for a country; falls back to the default (empty countries) tier. */
export function resolveTier(tiers: PriceTier[], country: string | null | undefined): PriceTier {
  const c = country?.toUpperCase();
  const hit = c ? tiers.find((t) => t.countries.includes(c)) : undefined;
  const fallback = tiers.find((t) => t.countries.length === 0);
  const tier = hit ?? fallback;
  if (!tier) throw new Error("No default price tier configured");
  return tier;
}
