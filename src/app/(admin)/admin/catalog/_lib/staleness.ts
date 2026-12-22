import type { KnowledgeEntry, Program, ProgramEdition } from "@/contracts";
import { nameSimilarity } from "./scholarships";

const DAY = 86_400_000;
export interface StaleRow { editionId: string; reasons: string[]; daysToDeadline?: number }

/** Staleness board (A5): unverified within N days, or unverified fields within 30 days of a deadline. */
export function stalenessBoard(editions: ProgramEdition[], now: Date, maxAgeDays = 180): StaleRow[] {
  const rows: StaleRow[] = [];
  for (const e of editions) {
    if (e.reviewStatus !== "published" || e.status === "archived") continue;
    const reasons: string[] = [];
    const verified = e.verifiedAt ? new Date(e.verifiedAt).getTime() : 0;
    if (!verified || now.getTime() - verified > maxAgeDays * DAY) reasons.push(`Not verified in ${maxAgeDays} days`);
    const dl = e.deadlines.application?.at;
    const days = dl ? Math.ceil((new Date(dl).getTime() - now.getTime()) / DAY) : undefined;
    if (days != null && days >= 0 && days <= 30 && e.needsVerification.length) reasons.push(`Unverified fields within 30 days of deadline: ${e.needsVerification.join(", ")}`);
    if (e.portal.linkHealth === "broken") reasons.push("Portal link broken");
    if (reasons.length) rows.push({ editionId: e.id, reasons, daysToDeadline: days });
  }
  return rows.sort((a, b) => (a.daysToDeadline ?? 9999) - (b.daysToDeadline ?? 9999));
}

/** Duplicate detection by name similarity within a university. */
export function findDuplicatePrograms(programs: Program[], threshold = 0.8): [Program, Program][] {
  const out: [Program, Program][] = [];
  for (let i = 0; i < programs.length; i++) for (let j = i + 1; j < programs.length; j++) {
    const a = programs[i], b = programs[j];
    if (a.universityId === b.universityId && a.level === b.level && nameSimilarity(a.name, b.name) >= threshold) out.push([a, b]);
  }
  return out;
}

export function knowledgeStale(e: KnowledgeEntry, now: Date): boolean {
  return !e.lastVerified || now.getTime() - new Date(e.lastVerified).getTime() > e.reverifyAfterDays * DAY;
}

/** Block publishing a knowledge entry that chat could not cite (A9). */
export function knowledgePublishProblems(e: KnowledgeEntry): string[] {
  const out: string[] = [];
  if (!e.sourceUrl) out.push("Source URL required");
  if (!e.lastVerified) out.push("Last verified date required");
  if (!e.body.trim()) out.push("Body is empty");
  return out;
}
