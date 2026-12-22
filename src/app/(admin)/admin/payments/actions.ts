"use server";
import { majorMinorField } from "@/lib/money-input";
import { z } from "zod";
import { adminAction, getAdminRuntime } from "@/modules/admin";
import { formAction } from "../../_ui";

const rt = () => getAdminRuntime();
const reason = z.string().trim().min(5, "A reason of at least 5 characters is required");
const pk = z.enum(["stripe", "paystack", "flutterwave", "remita"]);
export const refund = formAction(adminAction("billing.refund", { schema: z.object({ orderId: z.string().min(1), amountMinor: majorMinorField("refund amount"), reason }), resource: (i) => ({ type: "order", id: i.orderId }) }, (ctx, i) => rt().billing.refund(ctx, i)), () => "/admin/payments");
export const setKey = formAction(adminAction("billing.providers.edit", { schema: z.object({ provider: pk, name: z.string().min(1), value: z.string().min(8), reason }) }, (ctx, i) => rt().billing.setProviderKey(ctx, i)), () => "/admin/payments/providers");
export const configure = formAction(adminAction("billing.providers.edit", { schema: z.object({ provider: pk, enabled: z.string().optional().transform((v) => v === "on"), mode: z.enum(["test", "live"]), priority: z.coerce.number().int().min(1).max(9), reason }) }, (ctx, i) => rt().billing.configureProvider(ctx, i)), () => "/admin/payments/providers");
export const testConnection = formAction(adminAction("billing.providers.test", { schema: z.object({ provider: pk }) }, (ctx, i) => rt().billing.testConnection(ctx, i.provider)), () => "/admin/payments/providers");
export const verifyWebhook = formAction(adminAction("billing.providers.test", { schema: z.object({ provider: pk }) }, (ctx, i) => rt().billing.verifyWebhook(ctx, i.provider)), () => "/admin/payments/providers");
export const saveRouting = formAction(adminAction("billing.providers.edit", { schema: z.object({ countries: z.string(), providers: z.string(), reason }) }, (ctx, i) => {
  const list = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);
  const current = rt().billing.routing();
  return rt().billing.saveRouting(ctx, { reason: i.reason, rules: [{ id: "r1", countries: list(i.countries), currencies: ["*"], providers: list(i.providers) as never }, ...current.filter((r) => r.id !== "r1")] });
}), () => "/admin/payments/providers");
