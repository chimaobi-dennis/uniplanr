"use server";
import type { FormState } from "@/components/ui/form-state";
import { z } from "zod";
import { AppError, KnowledgeEntrySchema } from "@/contracts";
import { adminAction } from "@/modules/admin";
import { getKnowledge } from "@/modules/knowledge";
import { P } from "../catalog/_lib/permissions";
import { runForm } from "../catalog/_lib/run";
import { knowledgePublishProblems } from "../catalog/_lib/staleness";
import * as repo from "../catalog/_lib/repo";

const reason = z.string().optional();
const Save = z.object({
  id: z.string(), title: z.string().min(1), body: z.string(), tags: z.string().default(""), countries: z.string().default(""), tracks: z.string().default(""), levels: z.string().default(""),
  sourceUrl: z.string().url().optional().or(z.literal("")), lastVerified: z.string().optional(), reverifyAfterDays: z.coerce.number().int().positive().default(180), reason,
});
const csv = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);
const saveAct = adminAction(P.knowledgeEdit, { schema: Save, resource: (i) => ({ type: "knowledge_entry", id: i.id }) }, async (ctx, i) => {
  const prevAud = ((await getKnowledge().getEntry(i.id))?.appliesTo.audiences ?? []).filter((a) => !a.startsWith("level:"));
  const entry = KnowledgeEntrySchema.parse({
    id: i.id, title: i.title, body: i.body, tags: csv(i.tags), appliesTo: { countries: csv(i.countries).map((c) => c.toUpperCase()), tracks: csv(i.tracks), audiences: [...(prevAud), ...csv(i.levels).map((l) => `level:${l}`)] },
    sourceUrl: i.sourceUrl || undefined, lastVerified: i.lastVerified ? new Date(i.lastVerified).toISOString() : undefined, reverifyAfterDays: i.reverifyAfterDays, owner: ctx.actor.userId, status: "draft", version: 1,
  });
  const prev = await getKnowledge().getEntry(i.id);
  const saved = await repo.saveKnowledge(entry, ctx.actor);
  await ctx.write(prev ? "knowledge.update" : "knowledge.create", { type: "knowledge_entry", id: i.id }, { before: prev, after: saved }, i.reason);
  return saved;
});
export async function saveKnowledge(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(saveAct, fd, `/admin/knowledge/${fd.get("id")}`); }

const Pub = z.object({ id: z.string(), reason });
const pubAct = adminAction(P.knowledgePublish, { schema: Pub, resource: (i) => ({ type: "knowledge_entry", id: i.id }) }, async (ctx, i) => {
  const e = await getKnowledge().getEntry(i.id);
  if (!e) throw new AppError("not_found", "Entry not found");
  const problems = knowledgePublishProblems(e);
  if (problems.length) throw new AppError("validation_failed", problems.join("; "));
  const p = await getKnowledge().publishEntry(i.id, ctx.actor.userId);
  await ctx.write("knowledge.publish", { type: "knowledge_entry", id: i.id }, { after: { version: p.version } }, i.reason);
  return p;
});
export async function publishKnowledge(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(pubAct, fd, `/admin/knowledge/${fd.get("id")}`); }

const Roll = z.object({ id: z.string(), version: z.coerce.number().int(), reason: z.string().min(5, "Reason required") });
const rollAct = adminAction(P.knowledgeEdit, { schema: Roll, resource: (i) => ({ type: "knowledge_entry", id: i.id }) }, async (ctx, i) => {
  const e = await repo.rollbackKnowledge(i.id, i.version, ctx.actor);
  await ctx.write("knowledge.rollback", { type: "knowledge_entry", id: i.id }, { after: { restoredFrom: i.version } }, i.reason);
  return e;
});
export async function rollbackKnowledge(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(rollAct, fd, `/admin/knowledge/${fd.get("id")}`); }
