import { AppError, type PaymentProviderKey } from "@/contracts";
import type { AdminContext } from "../guard";
import type { AdminState } from "../store";
import type * as T from "../types";
import type { ExternalPorts } from "../ports";

export function createBillingAdminService(s: AdminState, ext: () => ExternalPorts = () => ({})) {
  const provider = (k: PaymentProviderKey) => { const p = s.providers.find((x) => x.key === k); if (!p) throw new AppError("not_found", "Unknown provider"); return p; };
  /** Never expose key values: this is the only shape that leaves the service. */
  const view = (p: T.ProviderSettings): T.ProviderSettings => ({ ...p, keys: p.keys.map(({ name, set, last4, updatedAt }) => ({ name, set, last4, updatedAt })) });
  return {
    plans: () => s.plans,
    async updatePlan(ctx: AdminContext, input: { key: T.PlanConfigRow["key"]; patch: Partial<Pick<T.PlanConfigRow, "monthlyMinor" | "seasonMinor" | "documentsPerPeriod" | "aiBudgetMicroUsd" | "smsMonthlyCap">>; reason: string }) {
      const p = s.plans.find((x) => x.key === input.key); if (!p) throw new AppError("not_found", "Plan not found");
      await ext().billing?.updatePlan?.(p.key, input.patch);
      const before = { ...p }; Object.assign(p, input.patch);
      await ctx.write("plans.update", { type: "plan", id: p.key }, { before, after: p }, input.reason);
    },
    coupons: (): T.CouponRow[] | Promise<T.CouponRow[]> => s.coupons,
    async saveCoupon(ctx: AdminContext, c: Omit<T.CouponRow, "redeemed">) {
      if (c.percentOff < 1 || c.percentOff > 100) throw new AppError("validation_failed", "Percent must be 1-100", { details: { field: "percentOff" } });
      const code = c.code.trim().toUpperCase(); const ex = s.coupons.find((x) => x.code === code);
      if (ex) { const before = { ...ex }; Object.assign(ex, c, { code }); await ctx.write("coupons.update", { type: "coupon", id: code }, { before, after: ex }); }
      else { s.coupons.push({ ...c, code, redeemed: 0 }); await ctx.write("coupons.create", { type: "coupon", id: code }, { after: c }); }
    },
    payments: (f: { status?: T.PaymentRow["status"]; provider?: PaymentProviderKey; q?: string } = {}) =>
      s.payments.filter((p) => (!f.status || p.status === f.status) && (!f.provider || p.provider === f.provider) && (!f.q || p.userEmail.includes(f.q) || p.id === f.q)),
    failedFollowUp: () => s.payments.filter((p) => p.status === "failed"),
    async refund(ctx: AdminContext, input: { orderId: string; amountMinor: number; reason: string }) {
      const o = s.payments.find((p) => p.id === input.orderId); if (!o) throw new AppError("not_found", "Order not found");
      if (!["paid", "partially_refunded"].includes(o.status)) throw new AppError("conflict", "Only paid orders can be refunded");
      if (input.amountMinor <= 0 || input.amountMinor + o.refundedMinor > o.amountMinor) throw new AppError("validation_failed", "Refund exceeds the paid amount", { details: { field: "amountMinor" } });
      await ext().billing?.refund?.(o.id, input.amountMinor);
      const before = { status: o.status, refundedMinor: o.refundedMinor };
      o.refundedMinor += input.amountMinor; o.status = o.refundedMinor === o.amountMinor ? "refunded" : "partially_refunded";
      await ctx.write("billing.refund", { type: "order", id: o.id }, { before, after: { status: o.status, refundedMinor: o.refundedMinor } }, input.reason);
    },
    // ── provider settings: write-only keys ──
    providers: () => s.providers.map(view),
    provider: (k: PaymentProviderKey) => view(provider(k)),
    routing: () => s.routing,
    async setProviderKey(ctx: AdminContext, input: { provider: PaymentProviderKey; name: string; value: string; reason: string }) {
      const p = provider(input.provider); const k = p.keys.find((x) => x.name === input.name);
      if (!k) throw new AppError("validation_failed", "Unknown key field", { details: { field: "name" } });
      if (input.value.length < 8) throw new AppError("validation_failed", "Key looks too short", { details: { field: "value" } });
      // Real: WS-L encrypts and stores (write-only); locally we keep only metadata.
      await ext().billing?.setProviderKeys?.(ctx.actor.userId, p.key, p.mode, { [input.name]: input.value });
      await ext().repos?.providers.setKey({ provider: p.key, mode: p.mode, name: input.name, value: input.value, actor: ctx.actor.userId });
      k.set = true; k.last4 = input.value.slice(-4); k.updatedAt = ctx.at;
      await ctx.write("billing.provider.key.set", { type: "payment_provider", id: p.key }, { after: { field: input.name, set: true } }, input.reason); // never the value
    },
    async configureProvider(ctx: AdminContext, input: { provider: PaymentProviderKey; enabled?: boolean; mode?: "test" | "live"; priority?: number; reason: string }) {
      const p = provider(input.provider); const before = { enabled: p.enabled, mode: p.mode, priority: p.priority };
      if ((input.enabled ?? p.enabled) && p.keys.some((k) => !k.set)) throw new AppError("conflict", "Set every key before enabling this provider");
      if (input.mode === "live" && !p.webhookVerifiedAt) throw new AppError("conflict", "Verify the webhook before switching to live");
      await ext().billing?.updateProviderSettings?.(ctx.actor.userId, { provider: p.key, mode: input.mode ?? p.mode, enabled: input.enabled ?? p.enabled, priority: input.priority ?? p.priority, countries: p.countries, currencies: p.currencies });
      await ext().repos?.providers.saveSettings({ provider: p.key, mode: input.mode ?? p.mode, enabled: input.enabled ?? p.enabled, priority: input.priority ?? p.priority, countries: p.countries, currencies: p.currencies, methods: p.methods });
      Object.assign(p, { enabled: input.enabled ?? p.enabled, mode: input.mode ?? p.mode, priority: input.priority ?? p.priority });
      await ctx.write("billing.provider.configure", { type: "payment_provider", id: p.key }, { before, after: { enabled: p.enabled, mode: p.mode, priority: p.priority } }, input.reason);
    },
    async testConnection(ctx: AdminContext, k: PaymentProviderKey) {
      const p = provider(k); p.lastTestAt = ctx.at;
      const real = await ext().billing?.testConnection?.(k);
      p.lastTestOk = real ? !!real.ok : p.keys.every((x) => x.set);
      await ext().repos?.providers.recordTest(k, p.mode, !!p.lastTestOk);
      await ctx.write("billing.provider.test", { type: "payment_provider", id: k }, { after: { ok: p.lastTestOk } });
      return { ok: p.lastTestOk };
    },
    async verifyWebhook(ctx: AdminContext, k: PaymentProviderKey) {
      const p = provider(k); if (!p.webhookSecretSet && !p.keys.every((x) => x.set)) throw new AppError("conflict", "Set keys and the webhook secret first");
      p.webhookVerifiedAt = ctx.at; await ctx.write("billing.provider.webhook_verify", { type: "payment_provider", id: k });
    },
    async saveRouting(ctx: AdminContext, input: { rules: T.RoutingRule[]; reason: string }) {
      for (const r of input.rules) for (const k of r.providers) provider(k); // unknown providers throw
      const before = s.routing; s.routing = input.rules;
      await ctx.write("billing.routing.save", { type: "routing", id: "payments" }, { before, after: input.rules }, input.reason);
    },
    /** Which providers a student in `country` paying `currency` is offered (enabled only, in rule order, fallback to next). */
    offered(country: string, currency: string): PaymentProviderKey[] {
      const rule = s.routing.find((r) => (r.countries.includes(country) || r.countries.includes("*")) && (r.currencies.includes(currency) || r.currencies.includes("*")));
      return (rule?.providers ?? []).filter((k) => provider(k).enabled);
    },
  };
}
