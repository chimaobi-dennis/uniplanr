"use server";
import { z } from "zod";
import { adminAction, getAdminRuntime, aiConsole } from "@/modules/admin";
import { TaskKeySchema } from "@/contracts";
import { bootstrap } from "@/composition";
import { formAction } from "../../_ui";
import { usdMicroField } from "@/lib/money-input";

const rt = () => getAdminRuntime();
const reason = z.string().trim().min(5, "A reason of at least 5 characters is required");
const back = (tab: string) => () => `/admin/ai?tab=${tab}`;
export const testProvider = formAction(adminAction("ai.providers.edit", { schema: z.object({ id: z.string().min(1) }) }, (ctx, i) => aiConsole(rt()).testProvider(ctx, i.id)), back("providers"));
export const setProviderKey = formAction(adminAction("ai.providers.edit", { schema: z.object({ id: z.string().min(1), key: z.string().trim().min(8, "That key looks too short") }) },
  async (ctx, i) => { const c = aiConsole(rt()); if (!c.setProviderKey) throw new Error("Keys are managed by the AI module"); await c.setProviderKey(ctx, { providerId: i.id, key: i.key }); }), back("providers"));
export const clearProviderKey = formAction(adminAction("ai.providers.edit", { schema: z.object({ id: z.string().min(1) }) },
  async (ctx, i) => { const c = aiConsole(rt()); if (!c.clearProviderKey) throw new Error("Keys are managed by the AI module"); await c.clearProviderKey(ctx, i.id); }), back("providers"));
export const testModel = formAction(adminAction("ai.models.edit", { schema: z.object({ modelId: z.string().min(1), task: TaskKeySchema }) }, (ctx, i) => { bootstrap(); return aiConsole(rt()).testModel(ctx, i); }), back("models"));
export const setModelStatus = formAction(adminAction("ai.models.edit", { schema: z.object({ modelId: z.string().min(1), status: z.enum(["draft", "active", "disabled", "deprecated"]) }) }, (ctx, i) => aiConsole(rt()).setModelStatus(ctx, i)), back("models"));
export const draftRoute = formAction(adminAction("ai.routes.edit", { schema: z.object({ task: TaskKeySchema, primaryModelId: z.string().min(1), fallbackModelIds: z.string().transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)), canaryPercent: z.coerce.number().min(0).max(100).default(0) }) }, (ctx, i) => aiConsole(rt()).draftRoute(ctx, i)), back("routes"));
export const promoteRoute = formAction(adminAction("ai.routes.activate", { schema: z.object({ routeId: z.string().min(1), force: z.string().optional(), reason: z.string().optional() }) },
  (ctx, i) => aiConsole(rt()).promoteRoute(ctx, i.routeId, { force: i.force === "on", reason: i.reason })), back("routes"));
export const rollbackRoute = formAction(adminAction("ai.routes.activate", { schema: z.object({ task: z.string().min(1) }) }, (ctx, i) => aiConsole(rt()).rollback(ctx, i.task)), back("routes"));
export const killSwitch = formAction(adminAction("ai.killswitch", { schema: z.object({ scope: z.enum(["global", "model"]), modelId: z.string().optional(), on: z.string().optional().transform((v) => v === "on"), reason }) }, (ctx, i) => aiConsole(rt()).setKillSwitch(ctx, { scope: i.scope, modelId: i.modelId, on: i.on, reason: i.reason })), back("settings"));
export const addModel = formAction(adminAction("ai.models.edit", { schema: z.object({ providerKey: z.string().min(1), providerModelId: z.string().trim().min(1).max(200), displayName: z.string().trim().min(1).max(120), inUsd: usdMicroField("input price"), outUsd: usdMicroField("output price"), tools: z.string().optional().transform((v) => v === "on"), structuredOutput: z.string().optional().transform((v) => v === "on"), vision: z.string().optional().transform((v) => v === "on"), reason }) },
  async (ctx, i) => { const c = aiConsole(rt()); if (!c.addModel) throw new Error("This registry is managed by the AI module"); await c.addModel(ctx, { ...i, inMicro: i.inUsd, outMicro: i.outUsd }); }), back("models"));
