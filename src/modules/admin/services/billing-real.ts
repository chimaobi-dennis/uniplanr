/**
 * Plans, payments, refunds and payment routing on the real stores: the billing module's `admin` facade (plan catalogue, orders, provider
 * adapters) plus the `setting` table for routing. Replaces the demo lists in `billing.ts`, which stay for fake mode only.
 * Provider credentials and enable/disable stay on the admin config repo (same table, same format); nothing here touches keys.
 */
import { AppError, type PaymentProviderKey, type PlanKey } from "@/contracts";
import type { AdminContext } from "../guard";
import type { BillingAdminPort } from "../ports";
import type { AdminState } from "../store";
import type * as T from "../types";
import type { SqlTx } from "../sql-audit";

const ROUTING_KEY = "billing.routing";
const PAID: PlanKey[] = ["pro", "premium"];
type PlanPatch = Partial<Pick<T.PlanConfigRow, "monthlyMinor" | "seasonMinor" | "documentsPerPeriod" | "aiBudgetMicroUsd" | "smsMonthlyCap">>;

export interface RealBilling {
  admin: BillingAdminPort;
}

export function createRealBillingOverrides(port: Required<Pick<BillingAdminPort, "catalog" | "updatePlan" | "setPlanPrices" | "listOrders" | "refund">> & BillingAdminPort, db: SqlTx, s: AdminState) {
  const plans = async (): Promise<T.PlanConfigRow[]> => {
    const cat = await port.catalog();
    const tier = cat.tiers.find((t) => t.countries.length === 0) ?? cat.tiers[0];
    return (["free", "pro", "premium"] as const).flatMap((key) => {
      const p = cat.plans[key];
      if (!p) return [];
      const price = tier?.prices[key];
      return [{ key, name: p.name, monthlyMinor: price?.monthly ?? 0, seasonMinor: price?.season ?? 0, currency: tier?.currency ?? "USD", documentsPerPeriod: p.documents.limit,
        aiBudgetMicroUsd: p.aiBudgetMicroUsd, smsMonthlyCap: p.smsMonthlyCap, features: { ...p.features }, providerPriceIds: {} } as T.PlanConfigRow];
    });
  };

  const emails = async (ids: string[]): Promise<Map<string, string>> => {
    const uuid = ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i));
    if (!uuid.length) return new Map();
    const rows = await db.$queryRawUnsafe<{ id: string; email: string }[]>('SELECT id::text AS id, email FROM app_user WHERE id = ANY($1::uuid[])', uuid);
    return new Map(rows.map((r) => [r.id, r.email]));
  };
  const payments = async (f: { status?: T.PaymentRow["status"]; provider?: PaymentProviderKey; q?: string } = {}): Promise<T.PaymentRow[]> => {
    const orders = (await port.listOrders({ status: f.status, provider: f.provider })) as { id: string; userId: string; plan: PlanKey; provider: PaymentProviderKey; status: T.PaymentRow["status"]; amountMinor: number; currency: string; refundedMinor: number; createdAt: Date | string; providerRef?: string }[];
    const mail = await emails(orders.map((o) => o.userId));
    const q = f.q?.toLowerCase();
    return orders.map((o) => ({ id: o.id, userId: o.userId, userEmail: mail.get(o.userId) ?? "(deleted account)", plan: o.plan, provider: o.provider, status: o.status, amountMinor: o.amountMinor, currency: o.currency,
      refundedMinor: o.refundedMinor, createdAt: new Date(o.createdAt).toISOString(), providerRef: o.providerRef ?? "" }))
      .filter((p) => !q || p.userEmail.toLowerCase().includes(q) || p.id === f.q)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  };

  return {
    plans,
    async updatePlan(ctx: AdminContext, input: { key: PlanKey; patch: PlanPatch; reason: string }) {
      const before = (await plans()).find((p) => p.key === input.key);
      if (!before) throw new AppError("not_found", "Plan not found");
      const { monthlyMinor, seasonMinor, documentsPerPeriod, aiBudgetMicroUsd, smsMonthlyCap } = input.patch;
      const cfg: Record<string, unknown> = {};
      if (documentsPerPeriod !== undefined) {
        const cat = await port.catalog();
        cfg.documents = { ...cat.plans[input.key]!.documents, limit: documentsPerPeriod };
      }
      if (aiBudgetMicroUsd !== undefined) cfg.aiBudgetMicroUsd = aiBudgetMicroUsd;
      if (smsMonthlyCap !== undefined) cfg.smsMonthlyCap = smsMonthlyCap;
      if (Object.keys(cfg).length) await port.updatePlan(input.key, cfg);
      if ((monthlyMinor !== undefined || seasonMinor !== undefined)) {
        if (!PAID.includes(input.key)) throw new AppError("validation_failed", "The Free plan has no price");
        await port.setPlanPrices(input.key as "pro" | "premium", { monthly: monthlyMinor, season: seasonMinor });
      }
      const after = (await plans()).find((p) => p.key === input.key);
      await ctx.write("plans.update", { type: "plan", id: input.key }, { before, after }, input.reason);
    },
    payments,
    failedFollowUp: () => payments({ status: "failed" }),
    async refund(ctx: AdminContext, input: { orderId: string; amountMinor: number; reason: string }) {
      const o = (await payments()).find((p) => p.id === input.orderId);
      if (!o) throw new AppError("not_found", "Order not found");
      if (!["paid", "partially_refunded"].includes(o.status)) throw new AppError("conflict", "Only paid orders can be refunded");
      if (input.amountMinor <= 0 || input.amountMinor + o.refundedMinor > o.amountMinor) throw new AppError("validation_failed", "Refund exceeds the paid amount", { details: { field: "amountMinor" } });
      let outcome: unknown;
      try { outcome = await port.refund(o.id, input.amountMinor); } catch (e) {
        throw new AppError("conflict", e instanceof Error ? e.message : "The provider refused the refund");
      }
      // The provider's refund webhook is the source of truth for the final status; the audit entry records what was asked of the provider.
      await ctx.write("billing.refund", { type: "order", id: o.id }, { before: { status: o.status, refundedMinor: o.refundedMinor }, after: { requestedMinor: input.amountMinor, outcome: (outcome as { outcome?: string } | undefined)?.outcome ?? "requested" } }, input.reason);
    },
    routing: () => s.routing,
    async loadRouting() {
      const r = await db.$queryRawUnsafe<{ value: unknown }[]>("SELECT value FROM setting WHERE key = $1", ROUTING_KEY);
      const v = r[0]?.value;
      if (Array.isArray(v) && v.length) s.routing = v as T.RoutingRule[];
    },
    async saveRouting(ctx: AdminContext, input: { rules: T.RoutingRule[]; reason: string }) {
      const known = new Set(s.providers.map((p) => p.key));
      for (const r of input.rules) for (const k of r.providers) if (!known.has(k)) throw new AppError("not_found", "Unknown provider");
      const before = s.routing;
      await db.$executeRawUnsafe(
        `INSERT INTO setting (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3::uuid, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        ROUTING_KEY, JSON.stringify(input.rules), /^[0-9a-f-]{36}$/i.test(ctx.actor.userId) ? ctx.actor.userId : null);
      s.routing = input.rules;
      await ctx.write("billing.routing.save", { type: "routing", id: "payments" }, { before, after: input.rules }, input.reason);
    },
  };
}
