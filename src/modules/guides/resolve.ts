import { addCalendarDays } from "./dates";
import { evaluate, type Facts } from "./conditions";
import type { Deadline, StepScope, StepTemplate, Track } from "./types";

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

const SPECIFICITY: Record<StepScope["level"], number> = { global: 0, destination: 1, university: 2, program_edition: 3, scholarship: 3 };

function scopeApplies(s: StepScope, ctx: ResolveContext, ed?: EditionContext, sch?: ScholarshipContext): boolean {
  switch (s.level) {
    case "global": return true;
    case "destination": return !s.country || s.country === (ed?.destinationId ?? ctx.destinationId);
    case "university": return !!ed && s.targetId === ed.universityId;
    case "program_edition": return !!ed && s.targetId === ed.editionId;
    case "scholarship": return !!sch && s.targetId === sch.scholarshipId;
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
    if (!cur || SPECIFICITY[t.scope.level] > SPECIFICITY[cur.scope.level] ||
        (SPECIFICITY[t.scope.level] === SPECIFICITY[cur.scope.level] && t.version > cur.version)) best.set(t.key, t);
  }
  return [...best.values()].filter((t) => t.scope.mode !== "hide");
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
    if (!hasFeature(ctx, tr.gating.entitlement)) { gated.add(trackKey); return false; }
    if (tr.gating.requiresAcceptedOffer && !ctx.acceptedEditionId) return false;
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
    if (!hasFeature(ctx, t.gating.entitlement)) { gated.add(t.trackKey); return; }
    if (t.gating.requiresAcceptedOffer && !ctx.acceptedEditionId) return;
    if (!evaluate(t.conditions, factsFor(ed, sch))) return;
    const suffix = ed ? `@${ed.editionId}` : sch ? `@${sch.scholarshipId}` : "";
    out.push({
      instanceKey: `${t.key}${suffix}`, stepKey: t.key, trackKey: t.trackKey, templateId: t.id, templateVersion: t.version,
      template: t, editionId: ed?.editionId, scholarshipId: sch?.scholarshipId, due: null, dependsOn: [], owner: t.owner, issues: [],
    });
  };

  // Per-plan steps (repeat once), with scope chain from the destination only (+ edition-scope overrides that apply to any chosen edition for "once" steps are ignored).
  const onceCands = pool.filter((t) => t.repeat === "once_per_plan" && t.scope.level !== "scholarship" &&
    (t.scope.level === "global" || (t.scope.level === "destination" && scopeApplies(t.scope, ctx))));
  const accepted = ctx.editions.find((e) => e.editionId === ctx.acceptedEditionId);
  for (const t of pickByKey(onceCands)) {
    // accepted-offer tracks are parameterised by the accepted edition
    emit(t, t.gating.requiresAcceptedOffer || trackByKey.get(t.trackKey)?.gating.requiresAcceptedOffer ? accepted : undefined);
  }

  // Per-programme steps: scope chain destination -> university -> edition, evaluated per edition.
  for (const ed of ctx.editions) {
    if (ctx.acceptedEditionId && ed.editionId !== ctx.acceptedEditionId) {
      // accepted-offer tracks only for the accepted edition; admission steps still run for all
    }
    const cands = pool.filter((t) => t.repeat === "per_program" && scopeApplies(t.scope, ctx, ed));
    for (const t of pickByKey(cands)) {
      const needsAccepted = t.gating.requiresAcceptedOffer || trackByKey.get(t.trackKey)?.gating.requiresAcceptedOffer;
      if (needsAccepted && ed.editionId !== ctx.acceptedEditionId) continue;
      emit(t, ed);
    }
  }

  // Edition-scope overrides/adds of "once" keys: an edition-scope template replaces a once step for that edition only by using repeat per_programme.

  // Scholarship steps
  for (const sch of ctx.scholarships ?? []) {
    const cands = pool.filter((t) => (t.repeat === "per_scholarship" || t.scope.level === "scholarship") && scopeApplies(t.scope, ctx, undefined, sch));
    for (const t of pickByKey(cands)) emit(t, undefined, sch);
  }

  // Dependencies: stepKey -> instance keys in the same edition/scholarship, falling back to the plan-level instance.
  const byKey = new Map<string, ResolvedStep[]>();
  for (const s of out) byKey.set(s.stepKey, [...(byKey.get(s.stepKey) ?? []), s]);
  for (const s of out) {
    for (const dep of s.template.dependencies) {
      const cands = byKey.get(dep) ?? [];
      const same = cands.find((c) => c.editionId === s.editionId && c.scholarshipId === s.scholarshipId);
      if (same) { s.dependsOn.push(same.instanceKey); continue; }
      const plan = cands.find((c) => !c.editionId && !c.scholarshipId);
      if (plan) { s.dependsOn.push(plan.instanceKey); continue; }
      // a plan-level step waits for every per-programme instance of the dependency
      const all = s.editionId || s.scholarshipId ? [] : cands;
      if (all.length) { s.dependsOn.push(...all.map((c) => c.instanceKey)); continue; }
      s.issues.push(`dependency ${dep} not in plan (skipped)`);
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
    case "fixed": return r.at;
    case "relative_to_deadline": {
      const ed = ctx.editions.find((e) => e.editionId === s.editionId);
      const sch = ctx.scholarships?.find((x) => x.scholarshipId === s.scholarshipId);
      // Plan-level steps follow the earliest matching deadline among the chosen editions.
      const earliest = ed || sch ? undefined : ctx.editions.map((e) => e.deadlines[r.anchor]).filter((d): d is Deadline => !!d).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
      const base = ed?.deadlines[r.anchor] ?? sch?.deadlines[r.anchor] ?? earliest ?? ctx.deadlines?.[r.anchor];
      if (!base) { s.issues.push(`deadline ${r.anchor} unknown: no due date`); return null; }
      return addCalendarDays(base, r.offsetDays);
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
