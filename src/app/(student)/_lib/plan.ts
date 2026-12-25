import type { Guide, GuideProgram, Step, Track, Entitlements } from "@/contracts";
import { daysUntil } from "./format";

export type TrackLock = { locked: false } | { locked: true; reason: "needs_offer" | "needs_plan"; message: string; upgrade?: "pro" | "premium" };

export const hasAcceptedOffer = (g: Pick<Guide, "programs">): boolean => g.programs.some((p) => p.accepted);

/**
 * A track is locked when it needs an accepted offer (Visa, Pre-arrival) or an entitlement the plan lacks.
 * The admission track is never gated by plan: callers must not pass gating for it, and we enforce it here too.
 */
/**
 * Getting in is never behind a plan: these tracks ignore any entitlement a track is (mis)configured with. Only an accepted offer opens visa and pre-arrival.
 * The database and seed key is "pre-arrival"; the fake fixtures use "pre_arrival". Both spellings are listed.
 */
export const NEVER_PAYWALLED_TRACKS: readonly string[] = ["admission", "visa", "pre-arrival", "pre_arrival"];
export const isNeverPaywalled = (trackKey: string): boolean => NEVER_PAYWALLED_TRACKS.includes(trackKey);

export function trackLock(track: Track, g: Pick<Guide, "programs">, ent: Pick<Entitlements, "features"> | null): TrackLock {
  if (track.key === "admission") return { locked: false };
  if (track.gating.requiresAcceptedOffer && !hasAcceptedOffer(g)) {
    return { locked: true, reason: "needs_offer", message: "Unlocks when you accept an offer." };
  }
  if (isNeverPaywalled(track.key)) return { locked: false };
  const feature = track.gating.entitlement as keyof Entitlements["features"] | undefined;
  if (feature && ent && !ent.features[feature]) {
    return { locked: true, reason: "needs_plan", message: `${track.name} is part of the Pro plan.`, upgrade: "pro" };
  }
  return { locked: false };
}

export const isDone = (s: Step) => s.status === "completed" || s.status === "skipped";

/** Effective status: a step with an unmet dependency or locked track is locked; past due and open is overdue. */
export function effectiveStatus(s: Step, steps: Step[], now: Date | string): Step["status"] {
  if (isDone(s)) return s.status;
  if (s.status === "locked") return "locked";
  const blocked = s.dependsOn.some((id) => { const d = steps.find((x) => x.id === id); return d && !isDone(d) && !d.optional; });
  if (blocked) return "locked";
  if (s.due && daysUntil(s.due.at, now) < 0) return "overdue";
  return s.status === "overdue" ? "overdue" : s.status;
}

export interface Progress { done: number; total: number; percent: number }
export function progressOf(steps: Step[]): Progress {
  const req = steps.filter((s) => !s.optional);
  const done = req.filter(isDone).length;
  return { done, total: req.length, percent: req.length ? Math.round((done / req.length) * 100) : 0 };
}

/** Progress for one programme: steps tied to it plus plan-wide steps. */
export function progressForProgram(g: Guide, programEditionId: string): Progress {
  return progressOf(g.steps.filter((s) => !s.context.programEditionId || s.context.programEditionId === programEditionId));
}

export function progressByTrack(g: Guide): Record<string, Progress> {
  const out: Record<string, Progress> = {};
  for (const t of g.tracks) out[t.key] = progressOf(g.steps.filter((s) => s.trackKey === t.key));
  return out;
}

/** Steps the student should do next, most urgent first; skips locked tracks and blocked steps. */
export function nextActions(g: Guide, ent: Pick<Entitlements, "features"> | null, now: Date | string, limit = 5): Step[] {
  const lockedTracks = new Set(g.tracks.filter((t) => trackLock(t, g, ent).locked).map((t) => t.key));
  return g.steps
    .filter((s) => s.owner === "student" && !isDone(s) && !lockedTracks.has(s.trackKey) && effectiveStatus(s, g.steps, now) !== "locked")
    .sort((a, b) => {
      const ad = a.due ? new Date(a.due.at).getTime() : Infinity;
      const bd = b.due ? new Date(b.due.at).getTime() : Infinity;
      return ad - bd || a.order - b.order;
    })
    .slice(0, limit);
}

export interface UpcomingDeadline { stepId: string; title: string; due: NonNullable<Step["due"]>; programEditionId?: string; days: number; overdue: boolean }
export function upcomingDeadlines(g: Guide, now: Date | string, limit = 8): UpcomingDeadline[] {
  return g.steps
    .filter((s): s is Step & { due: NonNullable<Step["due"]> } => !!s.due && !isDone(s))
    .map((s) => ({ stepId: s.id, title: s.title, due: s.due, programEditionId: s.context.programEditionId, days: daysUntil(s.due.at, now), overdue: daysUntil(s.due.at, now) < 0 }))
    .sort((a, b) => new Date(a.due.at).getTime() - new Date(b.due.at).getTime())
    .slice(0, limit);
}

/** Multi-programme timeline: deadline rows grouped by day, across programmes. */
export function timelineRows(g: Guide, now: Date | string): (UpcomingDeadline & { rank?: GuideProgram["rank"] })[] {
  return upcomingDeadlines(g, now, 200).map((d) => ({ ...d, rank: g.programs.find((p) => p.programEditionId === d.programEditionId)?.rank }));
}

/** Optimistic completion: returns a new guide with the step marked done (server result replaces it). */
export function withStepCompleted(g: Guide, stepId: string, now: string, answers?: Record<string, unknown>): Guide {
  return {
    ...g,
    steps: g.steps.map((s) => (s.id === stepId ? { ...s, status: "completed", completedAt: now, completedBy: "student", answers: { ...s.answers, ...answers } } : s)),
  };
}

/** Steps for a track, grouped by phase key (undefined phase last). */
export function stepsByPhase(steps: Step[]): { phase: string | null; steps: Step[] }[] {
  const sorted = [...steps].sort((a, b) => a.order - b.order);
  const groups = new Map<string | null, Step[]>();
  for (const s of sorted) { const k = s.phaseKey ?? null; groups.set(k, [...(groups.get(k) ?? []), s]); }
  return [...groups.entries()].map(([phase, st]) => ({ phase, steps: st }));
}
