"use server";
import { z } from "zod";
import { adminAction, getAdminRuntime } from "@/modules/admin";
import { inngest } from "@/inngest/client";
import { formAction } from "../../_ui";

const rt = () => getAdminRuntime();
export const setFlag = formAction(adminAction("system.flags.edit", { schema: z.object({ key: z.string().min(1), enabled: z.string().optional().transform((v) => v === "on"), rolloutPct: z.coerce.number().int().min(0).max(100) }) }, (ctx, i) => rt().system.setFlag(ctx, i)), () => "/admin/system");
export const retryJob = formAction(adminAction("system.jobs.retry", { schema: z.object({ id: z.string().min(1) }) }, (ctx, i) => rt().system.retryJob(ctx, i.id, process.env.INNGEST_EVENT_KEY ? async (name) => { await inngest.send({ name: `uniplanr/jobs.${name}` }); } : undefined)), () => "/admin/system");
export const saveSite = formAction(adminAction("system.settings.edit", { schema: z.object({
  siteName: z.string().min(1), supportEmail: z.email(), supportWhatsApp: z.string().max(40), supportHours: z.string().max(120),
  maintenanceMode: z.string().optional().transform((v) => v === "on"), emailVerificationRequired: z.string().optional().transform((v) => v === "on"),
  auditRetentionDays: z.coerce.number().int().min(365), softDeleteRetentionDays: z.coerce.number().int().min(7), chatRetentionDays: z.coerce.number().int().min(30) }) }, (ctx, i) => rt().system.saveSite(ctx, i)), () => "/admin/system");
