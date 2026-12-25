import { isPast, localDate, zonedToInstant } from "./dates";
import { resolveTemplates, type EditionContext, type ResolveContext, type ResolvedStep, type ScholarshipContext } from "./resolve";
import { scholarshipSubplan, type ScholarshipRequirements } from "./scholarship";
import type { Deadline, FormField, StepTemplate, Track } from "./types";
import type { Facts } from "./conditions";
import { setFact } from "./guide-util";

export type StepStatus = "open" | "done" | "skipped" | "withdrawn";

export interface GuideStep {
  instanceKey: string;
  stepKey: string;
  trackKey: string;
  templateId: string;
  templateVersion: number; // snapshot: the version this step was created or last updated from
  template: StepTemplate;
  editionId?: string;
  scholarshipId?: string;
  due: Deadline | null;
  dependsOn: string[];
  owner: "student" | "advisor";
  status: StepStatus;
  answers: Record<string, unknown>;
  completedAt?: string;
}

export interface GuideProgramme { editionId: string; rank: number; outcome: "pending" | "admitted" | "rejected"; accepted: boolean }
export interface GuideEvent { id: string; stepInstanceKey: string; kind: string; startsAt: string; timeZone: string; place?: string; title: string }

export interface Guide {
  id: string;
  userId: string;
  destinationId?: string;
  profileId?: string;
  timeZone?: string;
  selectionLockedAt?: string;
  facts: Facts; // profile/plan facts at plan creation, updated by form answers
  programmes: GuideProgramme[];
  scholarshipIds: string[];
  steps: GuideStep[];
  events: GuideEvent[];
  gatedTracks: string[];
  suggestAlternatives: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Everything the engine needs from the outside world, passed in (no hidden state). */
export interface GuideEnv {
  templates: StepTemplate[];
  tracks: Track[];
  now: () => string;
  features: Record<string, boolean | number>;
  editions: Record<string, EditionContext>;
  scholarships?: Record<string, { requirements: ScholarshipRequirements; deadlines?: Record<string, Deadline> }>;
  /** Portal limit on the number of programmes per application (from knowledge/destination), when known. */
  portalMaxProgrammes?: number;
  /** Anchor that locks the selection; default 'program_application'. */
  lockDeadline?: string;
}

export class GuideError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export interface GuideRepository {
  get(id: string): Promise<Guide | null>;
  save(g: Guide): Promise<void>;
  list(): Promise<Guide[]>;
}
export class InMemoryGuideRepository implements GuideRepository {
  private m = new Map<string, Guide>();
  async get(id: string) { const g = this.m.get(id); return g ? structuredClone(g) : null; }
  async save(g: Guide) { this.m.set(g.id, structuredClone(g)); }
  async list() { return [...this.m.values()].map((g) => structuredClone(g)); }
}

/* ---------- context ---------- */
export function buildContext(g: Guide, env: GuideEnv, overrideTemplates?: StepTemplate[]): ResolveContext {
  const generated = g.scholarshipIds.flatMap((id) => (env.scholarships?.[id] ? scholarshipSubplan(env.scholarships[id].requirements, { id }) : []));
  const sch: ScholarshipContext[] = g.scholarshipIds.map((id) => ({
    scholarshipId: id,
    deadlines: { ...(env.scholarships?.[id]?.deadlines ?? {}), ...(env.scholarships?.[id]?.requirements.deadline ? { scholarship_submission: env.scholarships[id].requirements.deadline! } : {}) },
  }));
  return {
    templates: [...(overrideTemplates ?? env.templates), ...generated],
    tracks: env.tracks,
    now: env.now(),
    destinationId: g.destinationId,
    editions: g.programmes.map((p) => ({ ...env.editions[p.editionId], editionId: p.editionId, rank: p.rank, facts: { ...(env.editions[p.editionId]?.facts ?? {}), outcome: p.outcome } })),
    scholarships: sch,
    acceptedEditionId: g.programmes.find((p) => p.accepted)?.editionId,
    facts: g.facts,
    features: env.features,
  };
}

export function toStep(r: ResolvedStep): GuideStep {
  return { instanceKey: r.instanceKey, stepKey: r.stepKey, trackKey: r.trackKey, templateId: r.templateId, templateVersion: r.templateVersion, template: r.template,
    editionId: r.editionId, scholarshipId: r.scholarshipId, due: r.due, dependsOn: r.dependsOn, owner: r.owner, status: "open", answers: {} };
}

/* ---------- create ---------- */
export interface CreateGuideInput { id?: string; userId: string; profileId?: string; timeZone?: string; destinationId?: string; facts: Facts; programmes: { editionId: string; rank?: number }[]; scholarshipIds?: string[] }

export async function createGuide(repo: GuideRepository, input: CreateGuideInput, env: GuideEnv): Promise<Guide> {
  const max = env.portalMaxProgrammes;
  if (max !== undefined && input.programmes.length > max) throw new GuideError("portal_limit", `The portal allows at most ${max} programmes per application.`);
  const now = env.now();
  const g: Guide = {
    id: input.id ?? `guide_${input.userId}_${Date.parse(now)}`, userId: input.userId, profileId: input.profileId, timeZone: input.timeZone, destinationId: input.destinationId, facts: input.facts,
    programmes: input.programmes.map((p, i) => ({ editionId: p.editionId, rank: p.rank ?? i + 1, outcome: "pending", accepted: false })),
    scholarshipIds: input.scholarshipIds ?? [], steps: [], events: [], gatedTracks: [], suggestAlternatives: false, createdAt: now, updatedAt: now,
  };
  const res = resolveTemplates(buildContext(g, env));
  g.steps = res.steps.map(toStep);
  g.gatedTracks = res.gatedTracks;
  await repo.save(g);
  return g;
}

/* ---------- re-resolve: add/update open steps only ---------- */
export interface ReplanReport { added: string[]; updated: string[]; withdrawn: string[]; untouched: string[]; dueChanged: { instanceKey: string; from: Deadline | null; to: Deadline | null }[] }

export function reresolve(g: Guide, env: GuideEnv, overrideTemplates?: StepTemplate[]): { guide: Guide; report: ReplanReport } {
  const next = structuredClone(g);
  const res = resolveTemplates(buildContext(next, env, overrideTemplates));
  const report: ReplanReport = { added: [], updated: [], withdrawn: [], untouched: [], dueChanged: [] };
  const existing = new Map(next.steps.map((s) => [s.instanceKey, s]));
  const seen = new Set<string>();
  for (const r of res.steps) {
    seen.add(r.instanceKey);
    const cur = existing.get(r.instanceKey);
    if (!cur) { next.steps.push(toStep(r)); report.added.push(r.instanceKey); continue; }
    if (cur.status === "done" || cur.status === "skipped") { report.untouched.push(r.instanceKey); continue; } // never touch completed work
    if (cur.status === "withdrawn") { Object.assign(cur, { ...toStep(r), answers: cur.answers }); report.added.push(r.instanceKey); continue; }
    const changed = cur.templateVersion !== r.templateVersion || JSON.stringify(cur.template) !== JSON.stringify(r.template) || JSON.stringify(cur.due) !== JSON.stringify(r.due);
    if (!changed) { report.untouched.push(r.instanceKey); continue; }
    if (JSON.stringify(cur.due) !== JSON.stringify(r.due)) report.dueChanged.push({ instanceKey: r.instanceKey, from: cur.due, to: r.due });
    Object.assign(cur, { templateId: r.templateId, templateVersion: r.templateVersion, template: r.template, due: r.due, dependsOn: r.dependsOn, owner: r.owner });
    report.updated.push(r.instanceKey);
  }
  for (const s of next.steps) {
    if (!seen.has(s.instanceKey) && s.status === "open" && Object.keys(s.answers).length === 0) { s.status = "withdrawn"; report.withdrawn.push(s.instanceKey); }
  }
  next.gatedTracks = res.gatedTracks;
  next.updatedAt = env.now();
  return { guide: next, report };
}

/* ---------- steps ---------- */
function formFields(s: GuideStep): FormField[] {
  return s.template.blocks.flatMap((b) => (b.type === "form" ? b.fields : []));
}

export interface CompleteResult { guide: Guide; profileUpdates: { path: string; value: unknown }[]; events: GuideEvent[] }

export function completeStep(g: Guide, instanceKey: string, env: GuideEnv, answers: Record<string, unknown> = {}): CompleteResult {
  const next = structuredClone(g);
  const step = next.steps.find((s) => s.instanceKey === instanceKey);
  if (!step) throw new GuideError("not_found", `Unknown step ${instanceKey}`);
  if (step.status !== "open") throw new GuideError("not_open", `Step ${instanceKey} is ${step.status}`);
  const blockers = step.dependsOn.filter((d) => { const x = next.steps.find((s) => s.instanceKey === d); return x && x.status === "open" && !x.template.optional; });
  if (blockers.length) throw new GuideError("blocked", `Waiting for: ${blockers.join(", ")}`);
  const fields = formFields(step);
  const missing = fields.filter((f) => f.required && (answers[f.key] === undefined || answers[f.key] === ""));
  if (missing.length) throw new GuideError("missing_answers", `Required: ${missing.map((m) => m.key).join(", ")}`);

  const profileUpdates: { path: string; value: unknown }[] = [];
  const evFields: Record<string, Partial<Record<"date" | "time" | "place" | "title", unknown>>> = {};
  for (const f of fields) {
    const v = answers[f.key];
    if (v === undefined || !f.writesTo) continue;
    if (f.writesTo.kind === "profile") profileUpdates.push({ path: f.writesTo.path, value: v });
    else (evFields[f.writesTo.eventKey] ??= {})[f.writesTo.part] = v;
  }
  const events: GuideEvent[] = [];
  const tz = typeof answers.timeZone === "string" ? answers.timeZone : typeof next.facts.timeZone === "string" ? next.facts.timeZone : "UTC";
  for (const [kind, e] of Object.entries(evFields)) {
    if (typeof e.date !== "string") continue;
    const [y, mo, d] = e.date.split("-").map(Number);
    const [h, mi] = (typeof e.time === "string" ? e.time : "00:00").split(":").map(Number);
    const ev: GuideEvent = { id: `${next.id}:${instanceKey}:${kind}`, stepInstanceKey: instanceKey, kind, startsAt: new Date(zonedToInstant({ y, mo, d, h, mi, s: 0 }, tz)).toISOString(), timeZone: tz, place: typeof e.place === "string" ? e.place : undefined, title: typeof e.title === "string" ? e.title : step.template.title };
    next.events = next.events.filter((x) => x.id !== ev.id).concat(ev);
    events.push(ev);
  }
  // Written at both roots: the bare path (as before) and under `profile.`, where factsFromProfile puts the same data at plan creation,
  // so a condition such as `profile.academic.highestDegree.country` sees an answer given in a step as well as one already in the profile.
  for (const u of profileUpdates) { setFact(next.facts, u.path, u.value); setFact(next.facts, `profile.${u.path}`, u.value); }
  step.answers = { ...step.answers, ...answers };
  step.status = "done";
  step.completedAt = env.now();
  next.updatedAt = env.now();
  return { guide: next, profileUpdates, events };
}

export function progress(g: Guide, trackKey?: string): { done: number; total: number; percent: number } {
  const steps = g.steps.filter((s) => s.status !== "withdrawn" && !s.template.optional && (!trackKey || s.trackKey === trackKey));
  const done = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
  return { done, total: steps.length, percent: steps.length ? Math.round((done / steps.length) * 100) : 0 };
}

/* ---------- programme selection, ranking and lock ---------- */
export function selectionLockAt(g: Guide, env: GuideEnv): Deadline | null {
  const name = env.lockDeadline ?? "program_application";
  const ds = g.programmes.map((p) => env.editions[p.editionId]?.deadlines[name]).filter((d): d is Deadline => !!d);
  if (!ds.length) return null;
  return ds.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
}
export function isSelectionLocked(g: Guide, env: GuideEnv): boolean {
  const l = selectionLockAt(g, env);
  return !!l && isPast(l, env.now());
}

export function setRanking(g: Guide, orderedEditionIds: string[], env: GuideEnv): Guide {
  if (isSelectionLocked(g, env)) throw new GuideError("selection_locked", "The round deadline has passed; your selection is locked.");
  const ids = new Set(g.programmes.map((p) => p.editionId));
  if (orderedEditionIds.length !== ids.size || !orderedEditionIds.every((i) => ids.has(i))) throw new GuideError("bad_ranking", "Ranking must list each chosen programme once.");
  const next = structuredClone(g);
  for (const p of next.programmes) p.rank = orderedEditionIds.indexOf(p.editionId) + 1;
  return reresolve(next, env).guide;
}

export function addProgramme(g: Guide, editionId: string, env: GuideEnv): Guide {
  if (g.programmes.some((p) => p.editionId === editionId)) return g;
  if (isSelectionLocked(g, env)) throw new GuideError("selection_locked", "The round deadline has passed; your selection is locked.");
  if (env.portalMaxProgrammes !== undefined && g.programmes.length >= env.portalMaxProgrammes) throw new GuideError("portal_limit", `The portal allows at most ${env.portalMaxProgrammes} programmes per application.`);
  const next = structuredClone(g);
  next.programmes.push({ editionId, rank: g.programmes.length + 1, outcome: "pending", accepted: false });
  return reresolve(next, env).guide;
}

/** Order to add programmes on the portal (rank ascending) for the basket checklist. */
export function portalBasketOrder(g: Guide): string[] {
  return [...g.programmes].sort((a, b) => a.rank - b.rank).map((p) => p.editionId);
}

/* ---------- decision step ---------- */
export function recordOutcome(g: Guide, editionId: string, outcome: "admitted" | "rejected", env: GuideEnv): Guide {
  const next = structuredClone(g);
  const p = next.programmes.find((x) => x.editionId === editionId);
  if (!p) throw new GuideError("not_found", `Programme ${editionId} is not in this guide`);
  if (p.accepted && outcome === "rejected") p.accepted = false;
  p.outcome = outcome;
  next.suggestAlternatives = next.programmes.every((x) => x.outcome === "rejected");
  next.updatedAt = env.now();
  return next;
}

/** Accept exactly one offer; unlocks and parameterises Visa and Pre-arrival for that edition. */
export function acceptOffer(g: Guide, editionId: string, env: GuideEnv): { guide: Guide; report: ReplanReport } {
  const p = g.programmes.find((x) => x.editionId === editionId);
  if (!p) throw new GuideError("not_found", `Programme ${editionId} is not in this guide`);
  if (p.outcome !== "admitted") throw new GuideError("not_admitted", "You can only accept a programme you were admitted to.");
  const next = structuredClone(g);
  for (const x of next.programmes) x.accepted = x.editionId === editionId;
  return reresolve(next, env);
}

/** Completes open document steps for a target when the document is ready (dependencies do not block: the file exists). */
export function markDocumentReady(g: Guide, target: { type: "program_edition" | "scholarship_edition"; id: string }, docType: string, env: GuideEnv): { guide: Guide; completed: string[] } {
  const next = structuredClone(g);
  const completed: string[] = [];
  for (const s of next.steps) {
    const onTarget = target.type === "program_edition" ? s.editionId === target.id : s.scholarshipId === target.id;
    const wants = s.template.completion.kind === "document_uploaded" && s.template.completion.documentType === docType;
    const viaChecklist = s.template.completion.kind === "manual" && s.template.stepType === "document" &&
      s.template.blocks.some((b) => b.type === "documentChecklist" && !b.fromTarget && b.items.length === 1 && b.items[0].documentType === docType);
    if (s.status === "open" && onTarget && (wants || viaChecklist)) { s.status = "done"; s.completedAt = env.now(); s.answers = { ...s.answers, documentReady: docType }; completed.push(s.instanceKey); }
  }
  next.updatedAt = env.now();
  return { guide: next, completed };
}

/* ---------- reminders feed (WS-K) ---------- */
export interface GuideDeadline { userId: string; guideId: string; stepId: string; stepKey: string; programEditionId?: string; title: string; deadlineAt: string; timeZone: string; status: "pending" | "done" | "skipped"; deepLink: string }
export interface GuideEventDate { userId: string; guideId: string; stepId: string; kind: string; startsAt: string; timeZone: string; place?: string; title: string }
export interface DeadlineChange { userId: string; guideId: string; stepId: string; kind: "deadline" | "event"; oldAt: string | null; newAt: string | null; reason: "edition_changed" | "template_changed" | "user_changed" }

export function listDeadlines(g: Guide): GuideDeadline[] {
  return g.steps.filter((s) => s.due && s.status !== "withdrawn").map((s) => ({
    userId: g.userId, guideId: g.id, stepId: s.instanceKey, stepKey: s.stepKey, programEditionId: s.editionId, title: s.template.title,
    deadlineAt: s.due!.at, timeZone: s.due!.timeZone, status: s.status === "open" ? "pending" : (s.status as "done" | "skipped"), deepLink: `/plan/${g.id}/steps/${encodeURIComponent(s.instanceKey)}`,
  }));
}
export function listEventDates(g: Guide): GuideEventDate[] {
  return g.events.map((e) => ({ userId: g.userId, guideId: g.id, stepId: e.stepInstanceKey, kind: e.kind, startsAt: e.startsAt, timeZone: e.timeZone, place: e.place, title: e.title }));
}
export function diffDeadlines(before: Guide, after: Guide, reason: DeadlineChange["reason"] = "edition_changed"): DeadlineChange[] {
  const out: DeadlineChange[] = [];
  const b = new Map(before.steps.map((s) => [s.instanceKey, s]));
  for (const s of after.steps) {
    const o = b.get(s.instanceKey);
    const oldAt = o?.due?.at ?? null, newAt = s.due?.at ?? null;
    if (oldAt !== newAt && s.status === "open") out.push({ userId: after.userId, guideId: after.id, stepId: s.instanceKey, kind: "deadline", oldAt, newAt, reason });
  }
  const be = new Map(before.events.map((e) => [e.id, e]));
  for (const e of after.events) {
    const o = be.get(e.id);
    if (o?.startsAt !== e.startsAt) out.push({ userId: after.userId, guideId: after.id, stepId: e.stepInstanceKey, kind: "event", oldAt: o?.startsAt ?? null, newAt: e.startsAt, reason: "user_changed" });
  }
  return out;
}

/* ---------- impact and preview ---------- */
export interface Impact { total: number; wouldAdd: number; wouldUpdate: number; guideIds: { added: string[]; updated: string[] } }

/** How many active guides a changed/published template would touch if re-resolved ("add to existing plans"). */
export function impact(candidate: StepTemplate, guides: Guide[], env: GuideEnv): Impact {
  const templates = env.templates.filter((t) => t.id !== candidate.id).concat({ ...candidate, status: "published" });
  const r: Impact = { total: guides.length, wouldAdd: 0, wouldUpdate: 0, guideIds: { added: [], updated: [] } };
  for (const g of guides) {
    const { report } = reresolve(g, env, templates);
    const touches = (k: string) => k.startsWith(candidate.key);
    if (report.added.some(touches)) { r.wouldAdd++; r.guideIds.added.push(g.id); }
    else if (report.updated.some(touches)) { r.wouldUpdate++; r.guideIds.updated.push(g.id); }
  }
  return r;
}

export interface SampleCase { facts: Facts; editionIds: string[]; scholarshipIds?: string[]; acceptedEditionId?: string; now?: string; destinationId?: string }
export interface PreviewStep { instanceKey: string; trackKey: string; title: string; due: Deadline | null; dueLocal: string | null; dependsOn: string[]; issues: string[] }

/** Render a track for a sample profile without saving anything (step builder preview and what-if). */
export function previewTrack(env: GuideEnv, sample: SampleCase, trackKey?: string, templates?: StepTemplate[]): { steps: PreviewStep[]; gatedTracks: string[]; issues: string[] } {
  const g: Guide = {
    id: "preview", userId: "preview", destinationId: sample.destinationId, facts: structuredClone(sample.facts),
    programmes: sample.editionIds.map((id, i) => ({ editionId: id, rank: i + 1, outcome: id === sample.acceptedEditionId ? "admitted" : "pending", accepted: id === sample.acceptedEditionId })),
    scholarshipIds: sample.scholarshipIds ?? [], steps: [], events: [], gatedTracks: [], suggestAlternatives: false, createdAt: sample.now ?? env.now(), updatedAt: sample.now ?? env.now(),
  };
  const e2 = sample.now ? { ...env, now: () => sample.now! } : env;
  const res = resolveTemplates(buildContext(g, e2, templates));
  return {
    steps: res.steps.filter((s) => !trackKey || s.trackKey === trackKey).map((s) => ({ instanceKey: s.instanceKey, trackKey: s.trackKey, title: s.template.title, due: s.due, dueLocal: s.due ? localDate(s.due) : null, dependsOn: s.dependsOn, issues: s.issues })),
    gatedTracks: res.gatedTracks, issues: res.issues,
  };
}
