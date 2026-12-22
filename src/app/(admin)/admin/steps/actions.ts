"use server";
import type { FormState } from "@/components/ui/form-state";
import { z } from "zod";
import { AppError, CountryCodeSchema, ResolveContextSchema, StepTemplateSchema, StepTypeSchema, TrackKeySchema, TrackSchema, type StepTemplate, type Track } from "@/contracts";
import { adminAction } from "@/modules/admin";
import { getAi, GatewayError } from "@/modules/ai";
import { bootstrap } from "@/composition";
import { getGuides } from "@/modules/guides";
import { getKnowledge } from "@/modules/knowledge";
import { P } from "../catalog/_lib/permissions";
import { newId, runForm } from "../catalog/_lib/run";
import { isCountryScopedTrack, scopeRefOf, type ScopeLevel } from "./_lib/scope";
import { asDraftFromAi, findDependencyCycle, legacyStepToTemplate, newBlock, stripLegacy, validateTemplate, type LegacyStep } from "../catalog/_lib/steps";

const reason = z.string().optional();

/** Save a draft. Status can never be set to published here: publish is its own permission and action. */
const Save = z.object({ json: z.string(), reason });
const saveAct = adminAction(P.stepsEdit, { schema: Save }, async (ctx, i) => {
  const raw = JSON.parse(i.json) as Record<string, unknown>;
  const v = validateTemplate({ ...raw, status: "draft" });
  if (!v.ok) throw new AppError("validation_failed", v.problems.join("; "));
  const guides = getGuides();
  const siblings = await guides.listTemplates({ trackKey: v.template.trackKey });
  const cycle = findDependencyCycle([...siblings.filter((s) => s.key !== v.template.key), v.template]);
  if (cycle) throw new AppError("validation_failed", `Dependency cycle: ${cycle.join(" → ")}`);
  const saved = await guides.saveDraft(v.template, ctx.actor.userId);
  await ctx.write("step_template.save_draft", { type: "step_template", id: saved.id }, { after: { key: saved.key, version: saved.version } }, i.reason);
  return saved;
});
export async function saveTemplateJson(json: string) { return saveAct({ json }); }

// ───── new track and new step (always DRAFTS; publishing stays its own permission) ─────
const slugKey = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
/** `GuidesApi.saveTrack` is WS-F's to add; until it exists this says so instead of pretending. */
interface TrackWriter { saveTrack?(track: Track, actorId: string): Promise<Track> }
const CreateTrack = z.object({ name: z.string().min(2, "Name required"), key: z.string().optional(), icon: z.string().optional(), entitlement: z.string().optional(), requiresAcceptedOffer: z.string().optional(), reason });
const createTrackAct = adminAction(P.stepsEdit, { schema: CreateTrack }, async (ctx, i) => {
  const guides = getGuides();
  const key = TrackKeySchema.parse(slugKey(i.key || i.name) || "track");
  const existing = await guides.listTracks();
  if (existing.some((t) => t.key === key)) throw new AppError("conflict", `A track with key "${key}" already exists`);
  const writer = guides as unknown as TrackWriter;
  if (!writer.saveTrack) throw new AppError("provider_unavailable", "Creating tracks needs GuidesApi.saveTrack (WS-F). Ask WS-F to add it; the form is ready.");
  const track = TrackSchema.parse({
    id: newId("track"), key, name: i.name, icon: i.icon || undefined, order: Math.max(0, ...existing.map((t) => t.order)) + 1,
    gating: { entitlement: i.entitlement || undefined, requiresAcceptedOffer: i.requiresAcceptedOffer === "on" }, scope: { level: "global", mode: "add" }, status: "draft",
  });
  const saved = await writer.saveTrack(track, ctx.actor.userId);
  await ctx.write("track.create", { type: "track", id: saved.id }, { after: saved }, i.reason);
  return saved;
});
export async function createTrack(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(createTrackAct, fd, "/admin/steps"); }

/** Where a form came from, so errors and success land back on the same journey map (never an open redirect). */
const backOf = (fd: FormData, fallback = "/admin/steps") => { const b = String(fd.get("back") ?? ""); return b.startsWith("/admin/steps") && !b.startsWith("//") ? b.split("&ok=")[0]!.split("&error=")[0]! : fallback; };
const LEVELS = ["global", "destination", "university", "program_edition", "scholarship"] as const;
const ScopeInput = { scopeLevel: z.enum(LEVELS).optional(), country: z.string().optional(), targetId: z.string().optional() };
/** Build a StepScope from form input. Visa/residence tracks default to Country and require one; other levels require their target. */
function buildScope(trackKey: string, i: { scopeLevel?: ScopeLevel; country?: string; targetId?: string }, mode: "add" | "override" | "hide" = "add") {
  const level: ScopeLevel = i.scopeLevel && !(i.scopeLevel === "global" && isCountryScopedTrack(trackKey)) ? i.scopeLevel : isCountryScopedTrack(trackKey) ? "destination" : "global";
  if (level === "global") return { level, mode } as const;
  if (level === "destination") {
    const c = CountryCodeSchema.safeParse((i.country ?? "").toUpperCase());
    if (!c.success) throw new AppError("validation_failed", isCountryScopedTrack(trackKey) ? "Visa and residence steps belong to a destination country: choose one." : "Choose the country this step applies to.");
    return { level, country: c.data, mode } as const;
  }
  if (!i.targetId) throw new AppError("validation_failed", `Choose the ${level === "university" ? "university" : level === "scholarship" ? "scholarship" : "programme edition"} this step applies to.`);
  return { level, targetId: i.targetId, mode } as const;
}

const CreateStep = z.object({ trackKey: z.string().min(1, "Choose a track"), title: z.string().min(2, "Title required"), stepType: StepTypeSchema.default("information"), summary: z.string().optional(), ...ScopeInput, reason });
const createStepAct = adminAction(P.stepsEdit, { schema: CreateStep }, async (ctx, i) => {
  const guides = getGuides();
  const [tracks, siblings] = await Promise.all([guides.listTracks(), guides.listTemplates({ trackKey: i.trackKey })]);
  const track = tracks.find((t) => t.key === i.trackKey);
  if (!track) throw new AppError("not_found", "Track not found");
  const scope = buildScope(track.key, i);
  const base = slugKey(i.title).replace(/-/g, "_") || "step";
  let key = `${track.key.replace(/-/g, "_")}.${base}`, n = 2;
  while (siblings.some((s) => s.key === key)) key = `${track.key.replace(/-/g, "_")}.${base}_${n++}`;
  const draft = validateTemplate({
    id: newId("step"), key, trackKey: track.key, stepType: i.stepType, title: i.title, summary: i.summary || undefined,
    blocks: [newBlock("richText", newId("blk"))], scope,
    // per-programme / per-scholarship scopes need the matching repeat so the resolver evaluates them there
    ...(scope.level === "program_edition" || scope.level === "university" ? { repeat: "per_program" } : scope.level === "scholarship" ? { repeat: "per_scholarship" } : {}),
    order: Math.max(0, ...siblings.map((s) => s.order)) + 1, version: 1, status: "draft", dependencies: [], sources: [],
  });
  if (!draft.ok) throw new AppError("validation_failed", draft.problems.join("; "));
  const saved = await guides.saveDraft(draft.template, ctx.actor.userId);
  await ctx.write("step_template.create", { type: "step_template", id: saved.id }, { after: { key: saved.key, trackKey: saved.trackKey, scope: saved.scope } }, i.reason);
  return saved;
});
export async function createStep(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(createStepAct, fd, backOf(fd), (t) => `/admin/steps/${t.id}`); }

// ───── override / hide a step at the scope being viewed (always a DRAFT; a manager publishes) ─────
const Derive = z.object({ id: z.string(), mode: z.enum(["override", "hide"]), ...ScopeInput, reason });
const deriveAct = adminAction(P.stepsEdit, { schema: Derive, resource: (i) => ({ type: "step_template", id: i.id }) }, async (ctx, i) => {
  const guides = getGuides();
  const all = await guides.listTemplates();
  const src = all.find((t) => t.id === i.id);
  if (!src) throw new AppError("not_found", "Step not found");
  const scope = buildScope(src.trackKey, { ...i, scopeLevel: i.scopeLevel ?? "global" }, i.mode);
  if (scope.level === "global") throw new AppError("validation_failed", "Choose a country, university, programme edition or scholarship to override or hide this step for.");
  const ref = scopeRefOf(scope);
  const existing = all.find((t) => t.key === src.key && t.scope.level === scope.level && scopeRefOf(t.scope) === ref);
  if (existing) return { template: existing, created: false };
  const clone = validateTemplate({ ...src, id: newId("step"), scope: { ...scope, overridesTemplateKey: src.key }, version: 1, status: "draft", effectiveFrom: undefined });
  if (!clone.ok) throw new AppError("validation_failed", clone.problems.join("; "));
  const saved = await guides.saveDraft(clone.template, ctx.actor.userId);
  await ctx.write(i.mode === "hide" ? "step_template.hide_here" : "step_template.override_here", { type: "step_template", id: saved.id }, { after: { key: saved.key, scope: saved.scope, basedOn: src.id } }, i.reason);
  return { template: saved, created: true };
});
export async function overrideStep(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(deriveAct, fd, backOf(fd), (d) => (String(fd.get("mode")) === "override" ? `/admin/steps/${d.template.id}` : backOf(fd))); }

// ───── country tools: copy from another country, draft with AI ─────
const Copy = z.object({ from: z.string(), to: z.string(), trackKey: z.string().optional(), reason });
const copyAct = adminAction(P.stepsEdit, { schema: Copy }, async (ctx, i) => {
  const from = CountryCodeSchema.safeParse(i.from.toUpperCase()), to = CountryCodeSchema.safeParse(i.to.toUpperCase());
  if (!from.success || !to.success) throw new AppError("validation_failed", "Choose a country to copy from and a country to copy to.");
  if (from.data === to.data) throw new AppError("validation_failed", "Choose two different countries.");
  const guides = getGuides();
  const all = await guides.listTemplates(i.trackKey ? { trackKey: i.trackKey } : undefined);
  const mine = all.filter((t) => t.scope.level === "destination" && t.scope.country === from.data);
  const existing = new Set(all.filter((t) => t.scope.level === "destination" && t.scope.country === to.data).map((t) => t.key));
  let copied = 0;
  for (const t of mine) {
    if (existing.has(t.key)) continue;
    const c = validateTemplate({ ...t, id: newId("step"), scope: { ...t.scope, country: to.data }, version: 1, status: "draft", effectiveFrom: undefined, sources: [] });
    if (!c.ok) continue;
    await guides.saveDraft(c.template, ctx.actor.userId); copied++;
  }
  await ctx.write("step_template.copy_country", { type: "country", id: to.data }, { after: { from: from.data, to: to.data, copied, track: i.trackKey ?? "all" } }, i.reason);
  return { copied, to: to.data };
});
export async function copyCountrySteps(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(copyAct, fd, backOf(fd, "/admin/steps?view=countries"), (d) => `/admin/steps?view=countries&copied=${d.copied}&to=${d.to}`); }

const CountryAi = z.object({ country: z.string(), trackKey: z.string(), reason });
const countryAiAct = adminAction(P.stepsEdit, { schema: CountryAi }, async (ctx, i) => {
  bootstrap();
  const c = CountryCodeSchema.safeParse(i.country.toUpperCase());
  if (!c.success) throw new AppError("validation_failed", "Choose a country.");
  const name = new Intl.DisplayNames(["en"], { type: "region" }).of(c.data) ?? c.data;
  const hits = await getKnowledge().searchKnowledge(`${name} ${i.trackKey}`, { limit: 8 }).catch(() => []);
  const knowledge = hits.map((h) => ({ id: h.entryId, title: h.title, body: h.snippet, sourceUrl: h.sourceUrl }));
  const run = await aiRun<{ templates: unknown[] }>("steps.generate", { trackKey: i.trackKey, prompt: `Create the ${i.trackKey} steps an international student needs for studying in ${name}. Only what the knowledge entries and official sources support.`, knowledge }, ctx.actor.userId);
  const drafts: StepTemplate[] = [];
  for (const t of run.output.templates ?? []) {
    const p = StepTemplateSchema.safeParse(t);
    if (p.success) drafts.push(await getGuides().saveDraft({ ...asDraftFromAi(p.data, []), id: newId("step"), trackKey: i.trackKey, scope: { level: "destination", country: c.data, mode: "add" } }, ctx.actor.userId));
  }
  await ctx.write("step_template.ai_country", { type: "country", id: c.data }, { after: { drafts: drafts.length, track: i.trackKey, model: run.meta.modelId } });
  return { drafts: drafts.length, country: c.data };
});
export async function draftCountryWithAi(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(countryAiAct, fd, backOf(fd, "/admin/steps?view=countries"), (d) => `/admin/steps?view=countries&generated=${d.drafts}&to=${d.country}`); }

const Id = z.object({ id: z.string() });
const impactAct = adminAction(P.stepsEdit, { schema: Id, resource: (i) => ({ type: "step_template", id: i.id }) }, async (_ctx, i) => getGuides().impact(i.id));
export async function previewImpact(id: string) { return impactAct({ id }); }

const Publish = z.object({ id: z.string(), addToExisting: z.string().optional(), reason: z.string().min(5, "Reason required") });
const publishAct = adminAction(P.stepsPublish, { schema: Publish, resource: (i) => ({ type: "step_template", id: i.id }) }, async (ctx, i) => {
  if (!(await getGuides().listTemplates()).some((x) => x.id === i.id)) throw new AppError("not_found", "Template not found");
  const impact = await getGuides().impact(i.id);
  const t = await getGuides().publishVersion(i.id, { addToExistingPlans: i.addToExisting === "on" }, ctx.actor.userId);
  await ctx.write("step_template.publish", { type: "step_template", id: i.id }, { after: { version: t.version, impact, addToExisting: i.addToExisting === "on" } }, i.reason);
  return t;
});
export async function publishTemplate(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(publishAct, fd, `/admin/steps/${fd.get("id")}`); }

const Sim = z.object({ trackKey: z.string(), nationality: z.string().optional(), tier: z.enum(["free", "pro", "premium"]).default("free"), editionId: z.string().optional(), now: z.string().optional() });
const simAct = adminAction(P.stepsEdit, { schema: Sim }, async (_ctx, i) => {
  const ctxIn = ResolveContextSchema.parse({ profile: { nationality: i.nationality }, plan: { tier: i.tier }, programEditionIds: i.editionId ? [i.editionId] : [], now: i.now ? new Date(i.now).toISOString() : new Date().toISOString() });
  return getGuides().previewTrack(i.trackKey, ctxIn);
});
export async function simulateTrack(input: z.input<typeof Sim>) { return simAct(input); }

const Legacy = z.object({ json: z.string(), trackKey: z.string(), reason });
const legacyAct = adminAction(P.stepsEdit, { schema: Legacy }, async (ctx, i) => {
  const { value, dropped } = stripLegacy(JSON.parse(i.json));
  const arr = (Array.isArray(value) ? value : [value]) as LegacyStep[];
  const out: StepTemplate[] = [];
  for (const [k, s] of arr.entries()) {
    const t = legacyStepToTemplate(s, { key: `${i.trackKey}.legacy_${k + 1}`, trackKey: i.trackKey, id: `tpl_legacy_${Date.now().toString(36)}_${k}`, order: k });
    out.push(await getGuides().saveDraft(t, ctx.actor.userId));
  }
  await ctx.write("step_template.legacy_import", { type: "track", id: i.trackKey }, { after: { imported: out.length, droppedFields: dropped.length } }, i.reason);
  return { imported: out.length, dropped: dropped.length };
});
export async function importLegacy(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(legacyAct, fd, "/admin/steps", (d) => `/admin/steps?imported=${d.imported}&dropped=${d.dropped}`); }

/** Gateway failures (no model configured, budget, provider down) become a readable admin error instead of a crash. */
async function aiRun<O>(task: "steps.generate" | "steps.improve", input: unknown, userId: string) {
  try { return await getAi().run<O>(task, input, { userId, plan: "premium" }); }
  catch (e) {
    if (e instanceof GatewayError) throw new AppError(e.code === "BUDGET_EXCEEDED" ? "budget_exhausted" : "ai_disabled", `AI not configured (${e.code}). Add a provider key and model under AI in the admin console, then try again.`);
    throw e;
  }
}

// ───── AI: drafts only. Output is forced to status=draft and never published. ─────
const Gen = z.object({ trackKey: z.string(), prompt: z.string().min(5), sourceText: z.string().optional(), sourceUrl: z.string().optional() });
const genAct = adminAction(P.stepsEdit, { schema: Gen }, async (ctx, i) => {
  bootstrap();
  const hits = await getKnowledge().searchKnowledge(`${i.trackKey} ${i.prompt}`, { limit: 8 }).catch(() => []);
  // search hits -> the step-builder AI input shape (integration adapter)
  const knowledge = hits.map((h) => ({ id: h.entryId, title: h.title, body: h.snippet, sourceUrl: h.sourceUrl }));
  const run = await aiRun<{ templates: unknown[] }>("steps.generate", { ...i, knowledge }, ctx.actor.userId);
  const drafts: StepTemplate[] = [];
  for (const t of run.output.templates ?? []) {
    const p = StepTemplateSchema.safeParse(t);
    if (p.success) drafts.push(await getGuides().saveDraft(asDraftFromAi(p.data, i.sourceUrl ? [{ url: i.sourceUrl }] : []), ctx.actor.userId));
  }
  await ctx.write("step_template.ai_generate", { type: "track", id: i.trackKey }, { after: { drafts: drafts.length, model: run.meta.modelId, promptVersion: run.meta.promptVersion, costMicroUsd: run.meta.costMicroUsd } });
  return { drafts: drafts.length, costMicroUsd: run.meta.costMicroUsd };
});
export async function generateSteps(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(genAct, fd, "/admin/steps", (d) => `/admin/steps?generated=${d.drafts}`); }

const Improve = z.object({ id: z.string() });
const improveAct = adminAction(P.stepsEdit, { schema: Improve, resource: (i) => ({ type: "step_template", id: i.id }) }, async (ctx, i) => {
  bootstrap();
  const t = (await getGuides().listTemplates()).find((x) => x.id === i.id);
  if (!t) throw new AppError("not_found", "Template not found");
  const run = await aiRun<{ template?: unknown; notes?: string[] }>("steps.improve", { template: t, knowledge: [] }, ctx.actor.userId);
  await ctx.write("step_template.ai_improve", { type: "step_template", id: i.id }, { after: { model: run.meta.modelId, promptVersion: run.meta.promptVersion } });
  const p = StepTemplateSchema.safeParse(run.output.template);
  return { suggestion: p.success ? asDraftFromAi(p.data, t.sources) : null, notes: run.output.notes ?? [] };
});
export async function improveTemplate(id: string) { return improveAct({ id }); }
