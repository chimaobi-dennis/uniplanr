import { AppError, type AnomalyFlag, type FieldDiff, type Program, type ProgramEdition, type ReviewItem } from "@/contracts";
import { TIME_SENSITIVE_FIELDS } from "./lifecycle";

/** Clone published editions into drafts for a new intake; time-sensitive fields flagged "needs verification". Nothing is overwritten. */
export function cloneForNextIntake(
  source: ProgramEdition[],
  target: { admissionPeriodId: string; academicYear: number; intakeTerm: "autumn" | "spring"; periodCode: string; periodId: string },
  newId: () => string,
): ProgramEdition[] {
  return source
    .filter((e) => e.reviewStatus === "published" && e.status !== "archived")
    .map((e) => ({
      ...structuredClone(e),
      id: newId(),
      academicYear: target.academicYear,
      intakeTerm: target.intakeTerm,
      admissionPeriodId: target.admissionPeriodId,
      status: "expected" as const,
      reviewStatus: "draft" as const,
      portal: { ...e.portal, periodCode: target.periodCode, periodId: target.periodId, linkHealth: "unchecked" as const, linkCheckedAt: undefined },
      sources: [],
      needsVerification: [...TIME_SENSITIVE_FIELDS],
      verifiedAt: undefined,
      verifiedBy: undefined,
      siEligible: undefined,
    }));
}

/** Programmes with a published edition last cycle but no listing this cycle. They are flagged, never closed automatically. */
export function findDiscontinuedCandidates(prev: ProgramEdition[], listedProgramIds: Set<string>): string[] {
  return [...new Set(prev.filter((e) => e.reviewStatus === "published").map((e) => e.programId))].filter((id) => !listedProgramIds.has(id));
}

const DAY = 86_400_000;
/** "Expected change" = new code and/or dates shifted by about a year; nothing else. */
export function isExpectedOnly(item: Pick<ReviewItem, "diffs" | "anomalies" | "kind">): boolean {
  if (item.anomalies.length > 0) return false;
  if (item.kind !== "edition_diff" && item.kind !== "new_edition") return false;
  return item.diffs.length > 0 && item.diffs.every((d) => d.expected);
}

/** A diff is "expected" if it is the program code, portal fields, or a date shifted by roughly one year (350-380 days). */
export function classifyDiff(path: string, before: unknown, after: unknown): FieldDiff {
  const codePath = path === "programCode" || path.startsWith("portal.");
  let expected = codePath;
  if (/(^|\.)at$/.test(path) && typeof before === "string" && typeof after === "string") {
    const delta = (new Date(after).getTime() - new Date(before).getTime()) / DAY;
    expected = delta >= 350 && delta <= 380;
  }
  return { path, before, after, expected };
}

/** Bulk accept: only rows with expected-only changes and NO anomaly flag. Returns accepted and refused (with reason). */
export function selectBulkAccept(items: ReviewItem[]): { accept: ReviewItem[]; refuse: { item: ReviewItem; reason: string }[] } {
  const accept: ReviewItem[] = [];
  const refuse: { item: ReviewItem; reason: string }[] = [];
  for (const item of items) {
    if (item.status !== "pending") continue;
    if (item.anomalies.length) refuse.push({ item, reason: `Anomaly: ${item.anomalies.join(", ")}` });
    else if (!isExpectedOnly(item)) refuse.push({ item, reason: "Contains changes beyond a new code or shifted dates" });
    else accept.push(item);
  }
  return { accept, refuse };
}

/** Bulk accept for brand-new programmes: pending `new_edition` items with no anomaly and a source attached. Nothing else is ever swept in. */
export function selectBulkAcceptNew(items: ReviewItem[]): { accept: ReviewItem[]; refuse: { item: ReviewItem; reason: string }[] } {
  const accept: ReviewItem[] = [];
  const refuse: { item: ReviewItem; reason: string }[] = [];
  for (const item of items) {
    if (item.status !== "pending" || item.kind !== "new_edition") continue;
    if (item.anomalies.length) refuse.push({ item, reason: `Anomaly: ${item.anomalies.join(", ")}` });
    else if (item.evidence.length === 0) refuse.push({ item, reason: "No source attached" });
    else accept.push(item);
  }
  return { accept, refuse };
}

export interface CostPreview { estimatedMicroUsd: number; capMicroUsd: number; withinCap: boolean; itemsToExtract: number; skippedUnchanged: number }
/** Cost preview before a run; unchanged pages (same content hash) cost nothing. */
export function previewCost(opts: { programmes: number; unchanged: number; perItemMicroUsd: number; capMicroUsd: number; escalationRate?: number; escalationMultiplier?: number }): CostPreview {
  const items = Math.max(0, opts.programmes - opts.unchanged);
  const esc = 1 + (opts.escalationRate ?? 0.1) * ((opts.escalationMultiplier ?? 8) - 1);
  const est = Math.round(items * opts.perItemMicroUsd * esc);
  return { estimatedMicroUsd: est, capMicroUsd: opts.capMicroUsd, withinCap: est <= opts.capMicroUsd, itemsToExtract: items, skippedUnchanged: opts.unchanged };
}
export function assertWithinCap(p: CostPreview) {
  if (!p.withinCap) throw new AppError("budget_exhausted", "Estimated cost exceeds the per-run cap. Raise the cap or narrow the scope.");
}

export function describeProgram(p: Program): string { return `${p.name} (${p.level})`; }
export type { AnomalyFlag };
