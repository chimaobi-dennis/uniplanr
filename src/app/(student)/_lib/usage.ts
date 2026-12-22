import type { Entitlements } from "@/contracts";

export interface Meter { label: string; used: number; limit: number | null; remaining: number | null; percent: number; low: boolean; resetsAt: string; unit: string }

/** Documents left and AI budget as simple meters. Budget is shown as a percentage, never in micro-dollars. */
export function usageMeters(ent: Entitlements): Meter[] {
  const docs = ent.documents;
  const b = ent.aiBudget;
  const docPct = docs.limit ? Math.min(100, Math.round((docs.used / docs.limit) * 100)) : 0;
  const aiPct = b.limitMicroUsd > 0 ? Math.min(100, Math.round((b.usedMicroUsd / b.limitMicroUsd) * 100)) : 100;
  return [
    { label: "Documents", used: docs.used, limit: docs.limit, remaining: docs.remaining, percent: docPct, low: docs.remaining !== null && docs.remaining <= 1, resetsAt: docs.resetsAt, unit: "documents" },
    { label: "AI help", used: aiPct, limit: 100, remaining: 100 - aiPct, percent: aiPct, low: b.exhausted || aiPct >= 80, resetsAt: b.resetsAt, unit: "%" },
  ];
}

export type UpgradeSurface = "scholarship_teaser" | "advisor_document" | "advisor_stuck" | "usage_low" | "sms";
export interface UpgradePrompt { surface: UpgradeSurface; plan: "pro" | "premium"; title: string; body: string; href: string }

/** Where upgrade prompts help. The admission plan itself is never paywalled: nothing here blocks core steps. */
export function upgradePrompts(ent: Entitlements, ctx: { scholarshipCount?: number; stuckSteps?: number; docReviewOpportunity?: boolean }): UpgradePrompt[] {
  const out: UpgradePrompt[] = [];
  if (!ent.features.scholarshipMatching && (ctx.scholarshipCount ?? 0) > 0) {
    const n = ctx.scholarshipCount!;
    out.push({ surface: "scholarship_teaser", plan: "pro", title: `${n} scholarship${n === 1 ? "" : "s"} may fit you`, body: "Upgrade to Pro to see which ones and how to apply.", href: "/pricing?from=scholarships" });
  }
  if (!ent.features.advisor && (ctx.stuckSteps ?? 0) > 0) {
    out.push({ surface: "advisor_stuck", plan: "premium", title: "Stuck on a step?", body: "A human advisor can walk you through it.", href: "/pricing?from=stuck" });
  }
  if (!ent.features.documentReview && ctx.docReviewOpportunity) {
    out.push({ surface: "advisor_document", plan: "premium", title: "Get a human to review your documents", body: "Premium advisors review and comment on your drafts.", href: "/pricing?from=documents" });
  }
  const docsLow = ent.documents.remaining !== null && ent.documents.remaining <= 1;
  if (docsLow || ent.aiBudget.exhausted) {
    out.push({ surface: "usage_low", plan: ent.plan === "pro" ? "premium" : "pro", title: ent.aiBudget.exhausted ? "AI help is used up for now" : "Almost out of documents", body: "Your plan and deadlines still work. Upgrade for more.", href: "/pricing?from=usage" });
  }
  return out;
}
