"use server";
import { z } from "zod";
import { AppError, ResolveContextSchema, StepTemplateSchema, StepTypeSchema, TrackKeySchema, TrackSchema, type StepTemplate, type Track } from "@/contracts";
import { adminAction } from "@/modules/admin";
import { getAi, GatewayError } from "@/modules/ai";
import { bootstrap } from "@/composition";
import { getGuides } from "@/modules/guides";
import { getKnowledge } from "@/modules/knowledge";
import { P } from "../catalog/_lib/permissions";
import { newId, runForm } from "../catalog/_lib/run";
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
export async function createTrack(fd: FormData) { await runForm(createTrackAct, fd, "/admin/steps"); }

const CreateStep = z.object({ trackKey: z.string().min(1, "Choose a track"), title: z.string().min(2, "Title required"), stepType: StepTypeSchema.default("information"), summary: z.string().optional(), reason });
const createStepAct = adminAction(P.stepsEdit, { schema: CreateStep }, async (ctx, i) => {
  const guides = getGuides();
  const [tracks, siblings] = await Promise.all([guides.listTracks(), guides.listTemplates({ trackKey: i.trackKey })]);
  const track = tracks.find((t) => t.key === i.trackKey);
  if (!track) throw new AppError("not_found", "Track not found");
  const base = slugKey(i.title).replace(/-/g, "_") || "step";
  let key = `${track.key.replace(/-/g, "_")}.${base}`, n = 2;
  while (siblings.some((s) => s.key === key)) key = `${track.key.replace(/-/g, "_")}.${base}_${n++}`;
  const draft = validateTemplate({
    id: newId("step"), key, trackKey: track.key, stepType: i.stepType, title: i.title, summary: i.summary || undefined,
    blocks: [newBlock("richText", newId("blk"))], scope: { level: "global", mode: "add" },
    order: Math.max(0, ...siblings.map((s) => s.order)) + 1, version: 1, status: "draft", dependencies: [], sources: [],
  });
  if (!draft.ok) throw new AppError("validation_failed", draft.problems.join("; "));
  const saved = await guides.saveDraft(draft.template, ctx.actor.userId);
  await ctx.write("step_template.create", { type: "step_template", id: saved.id }, { after: { key: saved.key, trackKey: saved.trackKey } }, i.reason);
  return saved;
});
export async function createStep(fd: FormData) { await runForm(createStepAct, fd, "/admin/steps", (t) => `/admin/steps/${t.id}`); }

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
export async function publishTemplate(fd: FormData) { await runForm(publishAct, fd, `/admin/steps/${fd.get("id")}`); }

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
export async function importLegacy(fd: FormData) { await runForm(legacyAct, fd, "/admin/steps", (d) => `/admin/steps?imported=${d.imported}&dropped=${d.dropped}`); }

/** Gateway failures (no model configured, budget, provider down) become a readable admin error instead of a crash. */
async function aiRun<O>(task: "steps.generate" | "steps.improve", input: unknown, userId: string) {
  try { return await getAi().run<O>(task, input, { userId, plan: "premium" }); }
  catch (e) {
    if (e instanceof GatewayError) throw new AppError(e.code === "BUDGET_EXCEEDED" ? "budget_exhausted" : "ai_disabled", `AI is not available for this task (${e.code}). Configure a provider key and model under AI in the admin console.`);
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
export async function generateSteps(fd: FormData) { await runForm(genAct, fd, "/admin/steps", (d) => `/admin/steps?generated=${d.drafts}`); }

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
