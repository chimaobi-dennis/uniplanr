import type { Guide, GuideProgram } from "@/contracts";

export type Outcome = GuideProgram["outcome"];
export const OUTCOMES: { value: Outcome; label: string }[] = [
  { value: "pending", label: "Waiting for a result" },
  { value: "admitted", label: "Admitted" },
  { value: "waitlisted", label: "Waitlisted" },
  { value: "rejected", label: "Rejected" },
  { value: "withdrawn", label: "Withdrawn" },
];

export class DecisionError extends Error {}

/** Selection is locked once the round deadline has passed (S2). `lockedAt` from the guide wins; otherwise derive from the earliest application deadline. */
export function isSelectionLocked(g: Pick<Guide, "selectionLockedAt">, roundDeadlineIso: string | undefined, now: Date | string): boolean {
  if (g.selectionLockedAt && new Date(g.selectionLockedAt) <= new Date(now)) return true;
  return !!roundDeadlineIso && new Date(roundDeadlineIso) <= new Date(now);
}

function renumber(programs: GuideProgram[]): GuideProgram[] {
  return programs.map((p, i) => ({ ...p, rank: i + 1 }));
}

/** Move a programme up/down one place. Throws when locked. */
export function moveProgram(programs: GuideProgram[], editionId: string, dir: -1 | 1, locked: boolean): GuideProgram[] {
  if (locked) throw new DecisionError("Your selection is locked: the round deadline has passed.");
  const list = [...programs].sort((a, b) => a.rank - b.rank);
  const i = list.findIndex((p) => p.programEditionId === editionId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return renumber(list);
  [list[i], list[j]] = [list[j], list[i]];
  return renumber(list);
}

/** Record an admission outcome. A rejected/withdrawn programme cannot stay accepted. */
export function recordOutcome(programs: GuideProgram[], editionId: string, outcome: Outcome): GuideProgram[] {
  if (!programs.some((p) => p.programEditionId === editionId)) throw new DecisionError("Unknown programme.");
  return programs.map((p) => p.programEditionId !== editionId ? p : { ...p, outcome, accepted: outcome === "admitted" ? p.accepted : false });
}

/** Accept exactly one admitted offer; all others lose accepted. Unlocks Visa and Pre-arrival tracks. */
export function acceptOffer(programs: GuideProgram[], editionId: string): GuideProgram[] {
  const target = programs.find((p) => p.programEditionId === editionId);
  if (!target) throw new DecisionError("Unknown programme.");
  if (target.outcome !== "admitted") throw new DecisionError("You can only accept a programme that admitted you.");
  return programs.map((p) => ({ ...p, accepted: p.programEditionId === editionId }));
}

export function declineAcceptance(programs: GuideProgram[]): GuideProgram[] {
  return programs.map((p) => ({ ...p, accepted: false }));
}
