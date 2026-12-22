import type { Plan } from "@/contracts";

/** The monthly and season prices of a plan as `listPlans(country)` returns them (one tier only). */
export function pricesFor(plan: Plan) {
  return { monthly: plan.prices.find((p) => p.period === "monthly")?.price, season: plan.prices.find((p) => p.period === "season_pass")?.price };
}

export function formatMoney(m: { amountMinor: number; currency: string }, locale = "en-GB"): string {
  const major = m.amountMinor / 100;
  return new Intl.NumberFormat(locale, { style: "currency", currency: m.currency, minimumFractionDigits: Number.isInteger(major) ? 0 : 2 }).format(major);
}

export const FEATURE_LINES: { key: "scholarshipMatching" | "aiDocuments" | "documentReview" | "advisor"; label: string }[] = [
  { key: "scholarshipMatching", label: "Scholarship matching and tracking" },
  { key: "aiDocuments", label: "AI-assisted document drafting" },
  { key: "documentReview", label: "Document review by a person" },
  { key: "advisor", label: "A named human advisor" },
];
