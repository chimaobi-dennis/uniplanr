"use server";
import { z } from "zod";
import { adminAction, getAdminRuntime } from "@/modules/admin";
import { TaskKeySchema } from "@/contracts";
import { formAction } from "../../_ui";

const rt = () => getAdminRuntime();
const reason = z.string().trim().min(5, "A reason of at least 5 characters is required");
const back = (tab: string) => () => `/admin/ai?tab=${tab}`;
export const testProvider = formAction(adminAction("ai.providers.edit", { schema: z.object({ id: z.string().min(1) }) }, (ctx, i) => rt().ai.testProvider(ctx, i.id)), back("providers"));
export const testModel = formAction(adminAction("ai.models.edit", { schema: z.object({ modelId: z.string().min(1), task: TaskKeySchema }) }, (ctx, i) => rt().ai.testModel(ctx, i)), back("models"));
export const setModelStatus = formAction(adminAction("ai.models.edit", { schema: z.object({ modelId: z.string().min(1), status: z.enum(["draft", "active", "disabled", "deprecated"]) }) }, (ctx, i) => rt().ai.setModelStatus(ctx, i)), back("models"));
export const draftRoute = formAction(adminAction("ai.routes.edit", { schema: z.object({ task: TaskKeySchema, primaryModelId: z.string().min(1), fallbackModelIds: z.string().transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)), canaryPercent: z.coerce.number().min(0).max(100).default(0) }) }, (ctx, i) => rt().ai.draftRoute(ctx, i)), back("routes"));
export const promoteRoute = formAction(adminAction("ai.routes.activate", { schema: z.object({ routeId: z.string().min(1) }) }, (ctx, i) => rt().ai.promoteRoute(ctx, i.routeId)), back("routes"));
export const rollbackRoute = formAction(adminAction("ai.routes.activate", { schema: z.object({ task: z.string().min(1) }) }, (ctx, i) => rt().ai.rollback(ctx, i.task)), back("routes"));
export const killSwitch = formAction(adminAction("ai.killswitch", { schema: z.object({ scope: z.enum(["global", "model"]), modelId: z.string().optional(), on: z.string().optional().transform((v) => v === "on"), reason }) }, (ctx, i) => rt().ai.setKillSwitch(ctx, { scope: i.scope, modelId: i.modelId, on: i.on, reason: i.reason })), back("settings"));
