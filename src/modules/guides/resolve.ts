import { addCalendarDays } from "./dates";
import { evaluate, type Facts } from "./conditions";
import type { Deadline, Scope, StepTemplate, Track } from "./types";

export interface EditionContext {
  editionId: string;
  universityId?: string;
  destinationId?: string;
  rank?: number;
  /** Named deadlines, e.g. { applicationDeadline: {at, timeZone}, documentsDeadline: ... } */
  deadlines: Record<string, Deadline>;
  facts?: Facts;
}

export interface ScholarshipContext {
  scholarshipId: string;
  deadlines: Record<string, Deadline>;
  facts?: Facts;
}

export interface ResolveContext {
  templates: StepTemplate[];
  tracks: Track[];
  now: string;
  destinationId?: string;
  /** Editions the student chose (all of them, for the Admission track). */
  editions: EditionContext[];
  scholarships?: ScholarshipContext[];
  /** The one accepted offer, if any: unlocks and parameterises Visa/Pre-arrival. */
  acceptedEditionId?: string;
  /** Profile/plan facts: nationality, tuitionCategory, languageTestPresent, plan ... */
  facts: Facts;
  /** Entitlement features by key (from billing). Missing = not granted. */
  features: Record<string, boolean | number>;
  /** Global named deadlines (fallback for edition lookups). */
  deadlines?: Record<string, Deadline>;
}

export interface ResolvedStep {
  instanceKey: string; // stepKey, or stepKey@editionId / stepKey@scholarshipId
  stepKey: string;
  trackKey: string;
  templateId: string;
  templateVersion: number;
  template: StepTemplate; // snapshot
  editionId?: string;
  scholarshipId?: string;
  due: Deadline | null;
  dependsOn: string[]; // instance keys
  owner: "student" | "advisor";
  issues: string[];
}

export interface ResolveResult {
  steps: ResolvedStep[];
  /** Tracks hidden by entitlement: the student sees they exist (name only). */
  gatedTracks: string[];
  issues: string[];
}

const SPECIFICITY: Record<Scope["kind"], number> = { global: 0, destination: 1, university: 2, programme_edition: 3, scholarship: 3 };

function scopeApplies(s: Scope, ctx: ResolveContext, ed?: EditionContext, sch?: ScholarshipContext): boolean {
  switch (s.kind) {
    case "global": return true;
    case "destination": return s.destinationId === (ed?.destinationId ?? ctx.destinationId);
    case "university": return !!ed && s.universityId === ed.universityId;
    case "programme_edition": return !!ed && s.editionId === ed.editionId;
    case "scholarship": return !!sch && s.scholarshipId === sch.scholarshipId;
  }
}

function hasFeature(ctx: ResolveContext, key?: string): boolean {
  if (!key) return true;
  const v = ctx.features[key];
  return v === true || (typeof v === "number" && v > 0);
}

/** Pick, per step key, the most specific applicable published template. `hide` removes the key. */
function pickByKey(cands: StepTemplate[]): StepTemplate[] {
  const best = new Map<string, StepTemplate>();
  for (const t of cands) {
    const cur = best.get(t.key);
    if (!cur || SPECIFICITY[t.scope.kind] > SPECIFICITY[cur.scope.kind] ||
        (SPECIFICITY[t.scope.kind] === SPECIFICITY[cur.scope.kind] && t.version > cur.version)) best.set(t.key, t);
  }
  return [...best.values()].filter((t) => t.mode !== "hide");
}

function active(t: StepTemplate, now: string): boolean {
  return t.status === "published" && (!t.effectiveFrom || Date.parse(t.effectiveFrom) <= Date.parse(now));
}

export function resolveTemplates(ctx: ResolveContext): ResolveResult {
  const issues: string[] = [];
  const trackByKey = new Map(ctx.tracks.map((t) => [t.key, t]));
  const gated = new Set<string>();
  const out: ResolvedStep[] = [];
  const pool = ctx.templates.filter((t) => active(t, ctx.now));

  const trackAllowed = (trackKey: string): boolean => {
    const tr = trackByKey.get(trackKey);
    if (!tr) { issues.push(`unknown track ${trackKey}`); return false; }
    if (!hasFeature(ctx, tr.requiresEntitlement)) { gated.add(trackKey); return false; }
    if (tr.requiresAcceptedOffer && !ctx.acceptedEditionId) return false;
    return true;
  };

  const factsFor = (ed?: EditionContext, sch?: ScholarshipContext): Facts => ({
    ...ctx.facts,
    ...(ed ? { edition: { id: ed.editionId, rank: ed.rank, accepted: ed.editionId === ctx.acceptedEditionId, ...(ed.facts ?? {}) } } : {}),
    ...(sch ? { scholarship: { id: sch.scholarshipId, ...(sch.facts ?? {}) } } : {}),
    hasAcceptedOffer: !!ctx.acceptedEditionId,
  });

  const emit = (t: StepTemplate, ed?: EditionContext, sch?: ScholarshipContext) => {
    if (!trackAllowed(t.trackKey)) return;
    if (!hasFeature(ctx, t.requiresEntitlement)) { gated.add(t.trackKey); return; }
    if (t.requiresAcceptedOffer && !ctx.acceptedEditionId) return;
    if (!evaluate(t.conditions, factsFor(ed, sch))) return;
    const suffix = ed ? `@${ed.editionId}` : sch ? `@${sch.scholarshipId}` : "";
    out.push({
      instanceKey: `${t.key}${suffix}`, stepKey: t.key, trackKey: t.trackKey, templateId: t.id, templateVersion: t.version,
      template: t, editionId: ed?.editionId, scholarshipId: sch?.scholarshipId, due: null, dependsOn: [], owner: t.owner, issues: [],
    });
  };

  // Per-plan steps (repeat once), with scope chain from the destination only (+ edition-scope overrides that apply to any chosen edition for "once" steps are ignored).
  const onceCands = pool.filter((t) => t.repeat === "once" && t.scope.kind !== "scholarship" &&
    (t.scope.kind === "global" || (t.scope.kind === "destination" && t.scope.destinationId === ctx.destinationId)));
  const accepted = ctx.editions.find((e) => e.editionId === ctx.acceptedEditionId);
  for (const t of pickByKey(onceCands)) {
    // accepted-offer tracks are parameterised by the accepted edition
    emit(t, t.requiresAcceptedOffer || trackByKey.get(t.trackKey)?.requiresAcceptedOffer ? accepted : undefined);
  }

  // Per-programme steps: scope chain destination -> university -> edition, evaluated per edition.
  for (const ed of ctx.editions) {
    if (ctx.acceptedEditionId && ed.editionId !== ctx.acceptedEditionId) {
      // accepted-offer tracks only for the accepted edition; admission steps still run for all
    }
    const cands = pool.filter((t) => t.repeat === "per_programme" && scopeApplies(t.scope, ctx, ed));
    for (const t of pickByKey(cands)) {
      const needsAccepted = t.requiresAcceptedOffer || trackByKey.get(t.trackKey)?.requiresAcceptedOffer;
      if (needsAccepted && ed.editionId !== ctx.acceptedEditionId) continue;
      emit(t, ed);
    }
  }

  // Edition-scope overrides/adds of "once" keys: an edition-scope template replaces a once step for that edition only by using repeat per_programme.

  // Scholarship steps
  for (const sch of ctx.scholarships ?? []) {
    const cands = pool.filter((t) => (t.repeat === "per_scholarship" || t.scope.kind === "scholarship") && scopeApplies(t.scope, ctx, undefined, sch));
    for (const t of pickByKey(cands)) emit(t, undefined, sch);
  }

  // Dependencies: stepKey -> instance keys in the same edition/scholarship, falling back to the plan-level instance.
  const byKey = new Map<string, ResolvedStep[]>();
  for (const s of out) byKey.set(s.stepKey, [...(byKey.get(s.stepKey) ?? []), s]);
  for (const s of out) {
    for (const dep of s.template.dependsOn) {
      const cands = byKey.get(dep) ?? [];
      const match = cands.find((c) => c.editionId === s.editionId && c.scholarshipId === s.scholarshipId) ??
        cands.find((c) => !c.editionId && !c.scholarshipId) ?? (s.editionId ? undefined : cands[0]);
      if (match) s.dependsOn.push(match.instanceKey);
      else s.issues.push(`dependency ${dep} not in plan (skipped)`);
    }
  }

  // Topological order + cycle detection
  const ordered = topo(out, issues);

  // Due dates, in dependency order
  const dueByInstance = new Map<string, Deadline | null>();
  for (const s of ordered) {
    s.due = computeDue(s, ctx, dueByInstance, byKey);
    dueByInstance.set(s.instanceKey, s.due);
  }

  const trackOrder = new Map(ctx.tracks.map((t) => [t.key, t.order]));
  ordered.sort((a, b) => (trackOrder.get(a.trackKey) ?? 0) - (trackOrder.get(b.trackKey) ?? 0) || a.template.order - b.template.order || a.instanceKey.localeCompare(b.instanceKey));
  return { steps: ordered, gatedTracks: [...gated], issues };
}

function topo(steps: ResolvedStep[], issues: string[]): ResolvedStep[] {
  const map = new Map(steps.map((s) => [s.instanceKey, s]));
  const state = new Map<string, 0 | 1 | 2>();
  const res: ResolvedStep[] = [];
  const visit = (s: ResolvedStep) => {
    const st = state.get(s.instanceKey);
    if (st === 2) return;
    if (st === 1) { issues.push(`dependency cycle at ${s.instanceKey}`); s.dependsOn = s.dependsOn.filter((d) => state.get(d) !== 1); return; }
    state.set(s.instanceKey, 1);
    for (const d of s.dependsOn) { const n = map.get(d); if (n) visit(n); }
    state.set(s.instanceKey, 2);
    res.push(s);
  };
  steps.forEach(visit);
  return res;
}

function computeDue(s: ResolvedStep, ctx: ResolveContext, due: Map<string, Deadline | null>, byKey: Map<string, ResolvedStep[]>): Deadline | null {
  const r = s.template.dueDate;
  switch (r.kind) {
    case "none": return null;
    case "fixed": return { at: r.at, timeZone: r.timeZone };
    case "relative_to_deadline": {
      const ed = ctx.editions.find((e) => e.editionId === s.editionId);
      const sch = ctx.scholarships?.find((x) => x.scholarshipId === s.scholarshipId);
      const base = ed?.deadlines[r.deadline] ?? sch?.deadlines[r.deadline] ?? ctx.deadlines?.[r.deadline];
      if (!base) { s.issues.push(`deadline ${r.deadline} unknown: no due date`); return null; }
      return addCalendarDays(base, r.offsetDays, r.timeOfDay);
    }
    case "relative_to_step": {
      const cands = byKey.get(r.stepKey) ?? [];
      const target = cands.find((c) => c.editionId === s.editionId && c.scholarshipId === s.scholarshipId) ?? cands[0];
      const base = target ? due.get(target.instanceKey) : null;
      if (!base) { s.issues.push(`step ${r.stepKey} has no due date: no due date`); return null; }
      return addCalendarDays(base, r.offsetDays);
    }
  }
}
