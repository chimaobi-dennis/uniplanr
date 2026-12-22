"use server";
import { z } from "zod";
import { adminAction, getAdminRuntime } from "@/modules/admin";
import { formAction } from "../../_ui";
import { majorMinorField, usdMicroField } from "@/lib/money-input";

const rt = () => getAdminRuntime();
const reason = z.string().trim().min(5, "A reason of at least 5 characters is required");
export const updatePlan = formAction(adminAction("plans.edit", { schema: z.object({
  key: z.enum(["free", "pro", "premium"]), monthlyMinor: majorMinorField("monthly price"), seasonMinor: majorMinorField("season pass price"),
  documentsPerPeriod: z.string().transform((v) => (v === "" ? null : Number(v))), aiBudgetMicroUsd: usdMicroField("AI budget"), smsMonthlyCap: z.coerce.number().int().min(0), reason }) },
  (ctx, { key, reason: r, ...patch }) => rt().billing.updatePlan(ctx, { key, patch, reason: r })), () => "/admin/plans");
export const saveCoupon = formAction(adminAction("coupons.edit", { schema: z.object({
  code: z.string().trim().min(3).max(32), percentOff: z.coerce.number().int(), maxRedemptions: z.string().transform((v) => (v === "" ? null : Number(v))),
  expiresAt: z.string().transform((v) => (v ? new Date(v).toISOString() : null)), plans: z.string().transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)), active: z.string().optional().transform((v) => v === "on") }) },
  (ctx, i) => rt().billing.saveCoupon(ctx, { ...i, plans: i.plans as ("free" | "pro" | "premium")[] })), () => "/admin/plans");
