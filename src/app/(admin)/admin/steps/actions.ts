"use server";
import { z } from "zod";
import { AppError, ResolveContextSchema, StepTemplateSchema, type StepTemplate } from "@/contracts";
import { adminAction } from "@/modules/admin";
import { getAi, GatewayError } from "@/modules/ai";
import { bootstrap } from "@/composition";
import { getGuides } from "@/modules/guides";
import { getKnowledge } from "@/modules/knowledge";
import { P } from "../catalog/_lib/permissions";
import { runForm } from "../catalog/_lib/run";
import { asDraftFromAi, findDependencyCycle, legacyStepToTemplate, stripLegacy, validateTemplate, type LegacyStep } from "../catalog/_lib/steps";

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
