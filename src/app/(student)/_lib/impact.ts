import type { MatchResult } from "@/contracts";

export interface MatchImpact { added: string[]; removed: string[]; improved: string[]; worsened: string[]; changed: boolean }
const RANK: Record<string, number> = { not_eligible: 0, unclear: 1, likely: 2, eligible: 3 };

/** "Your matches changed": compare match sets before/after a profile edit. Never changes a verdict itself. */
export function matchImpact(before: MatchResult[], after: MatchResult[]): MatchImpact {
  const b = new Map(before.map((m) => [m.programEditionId, m.eligibility.verdict]));
  const a = new Map(after.map((m) => [m.programEditionId, m.eligibility.verdict]));
  const added = [...a.keys()].filter((k) => !b.has(k));
  const removed = [...b.keys()].filter((k) => !a.has(k));
  const improved: string[] = [], worsened: string[] = [];
  for (const [k, v] of a) {
    const prev = b.get(k);
    if (prev === undefined || prev === v) continue;
    ((RANK[v] ?? 1) > (RANK[prev] ?? 1) ? improved : worsened).push(k);
  }
  return { added, removed, improved, worsened, changed: !!(added.length || removed.length || improved.length || worsened.length) };
}
