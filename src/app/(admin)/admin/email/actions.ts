"use server";
import { z } from "zod";
import { adminAction, getAdminRuntime } from "@/modules/admin";
import { formAction } from "../../_ui";

const rt = () => getAdminRuntime();
export const saveTemplate = formAction(adminAction("email.templates.edit", { schema: z.object({ key: z.string().regex(/^[a-z0-9_.]+$/), name: z.string().min(1), subject: z.string().max(200).default(""), body: z.string().min(1), channel: z.enum(["email", "sms", "in_app"]) }) }, (ctx, i) => rt().comms.saveTemplate(ctx, i)), () => "/admin/email?tab=templates");
export const testSend = formAction(adminAction("email.send_test", { schema: z.object({ key: z.string().min(1), to: z.string().min(3) }) }, (ctx, i) => rt().comms.testSend(ctx, i)), () => "/admin/email?tab=templates");
export const setRule = formAction(adminAction("email.rules.edit", { schema: z.object({ key: z.string().min(1), enabled: z.string().optional().transform((v) => v === "on"), cadence: z.string().min(1) }) }, (ctx, i) => rt().comms.setRule(ctx, i)), () => "/admin/email?tab=rules");
export const retry = formAction(adminAction("email.queue.retry", { schema: z.object({ id: z.string().min(1) }) }, (ctx, i) => rt().comms.retry(ctx, i.id)), () => "/admin/email?tab=queue");
export const testProvider = formAction(adminAction("email.providers.test", { schema: z.object({ which: z.enum(["brevo", "sms"]) }) }, (ctx, i) => rt().comms.testProvider(ctx, i.which)), () => "/admin/email?tab=settings");
export const saveSettings = formAction(adminAction("email.rules.edit", { schema: z.object({ dailySendLimit: z.coerce.number().int().min(0), alertThresholdFailurePct: z.coerce.number().min(0).max(100), quietHoursStart: z.string().regex(/^\d{2}:\d{2}$/), quietHoursEnd: z.string().regex(/^\d{2}:\d{2}$/) }) }, (ctx, i) => rt().comms.saveSettings(ctx, i)), () => "/admin/email?tab=settings");
