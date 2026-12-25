import type { BillingService } from "../service";
import { resolveTier } from "../plans";
import type { CouponService } from "../coupons";
import type { TermsService } from "../terms";
import type { PlanCatalogRepository } from "../stores";
import type { ProviderConfigStore } from "./config";
import { routeProviders } from "./router";
import {
  ProviderError, ProviderUnavailableError, SignatureError,
  type NormalizedEvent, type OrderStatus, type PaymentOrder, type PaymentProvider, type PaymentProviderKey,
} from "./types";

export interface OrderStore {
  get(id: string): Promise<PaymentOrder | null>;
  findByIdempotencyKey(userId: string, key: string): Promise<PaymentOrder | null>;
  findByProviderRef(provider: PaymentProviderKey, ref: string): Promise<PaymentOrder | null>;
  put(o: PaymentOrder): Promise<void>;
  listByUser(userId: string): Promise<PaymentOrder[]>;
  /** Account deletion: keep orders for tax, detach them from the user and drop checkout URLs. */
  anonymize(userId: string): Promise<number>;
  list(filter?: { status?: OrderStatus; from?: Date; to?: Date; provider?: PaymentProviderKey }): Promise<PaymentOrder[]>;
}
export interface PaymentEventStore {
  /** true if newly recorded; false if this (provider,eventId) was already seen. */
  record(provider: PaymentProviderKey, eventId: string, signatureVerified: boolean, at: Date): Promise<boolean>;
  /** Forget an event whose handling did not finish, so the provider's retry is processed again. */
  forget(provider: PaymentProviderKey, eventId: string): Promise<void>;
}

export class InMemoryOrderStore implements OrderStore {
  private rows = new Map<string, PaymentOrder>();
  async get(id: string) { return this.rows.get(id) ?? null; }
  async findByIdempotencyKey(u: string, k: string) { return [...this.rows.values()].find((o) => o.userId === u && o.idempotencyKey === k) ?? null; }
  async findByProviderRef(p: PaymentProviderKey, r: string) { return [...this.rows.values()].find((o) => o.provider === p && o.providerRef === r) ?? null; }
  async put(o: PaymentOrder) { this.rows.set(o.id, { ...o }); }
  async listByUser(u: string) { return [...this.rows.values()].filter((o) => o.userId === u); }
  async anonymize(u: string) {
    const rows = [...this.rows.values()].filter((o) => o.userId === u);
    for (const o of rows) this.rows.set(o.id, { ...o, userId: `deleted:${o.id}`, checkoutUrl: undefined });
    return rows.length;
  }
  async list(f: { status?: OrderStatus; from?: Date; to?: Date; provider?: PaymentProviderKey } = {}) {
    return [...this.rows.values()].filter((o) => (!f.status || o.status === f.status) && (!f.provider || o.provider === f.provider) && (!f.from || o.createdAt >= f.from) && (!f.to || o.createdAt < f.to));
  }
}
export class InMemoryPaymentEvents implements PaymentEventStore {
  private seen = new Set<string>();
  async record(p: PaymentProviderKey, id: string) {
    const k = `${p}|${id}`;
    if (this.seen.has(k)) return false;
    this.seen.add(k);
    return true;
  }
  async forget(p: PaymentProviderKey, id: string) { this.seen.delete(`${p}|${id}`); }
}

export type WebhookOutcome =
  | { handled: true; action: "applied" | "duplicate" | "ignored" | "order_not_found" | "amount_mismatch" | "unconfirmed" }
  | { handled: false; reason: "bad_signature" | "provider_disabled" };

export interface CheckoutRequest {
  userId: string;
  email: string;
  plan: "pro" | "premium";
  period: "monthly" | "season_pass";
  country: string;
  idempotencyKey: string;
  couponCode?: string;
  preferredProvider?: PaymentProviderKey;
  successUrl: string;
  cancelUrl: string;
}

export interface OrderDeps {
  billing: BillingService;
  catalog: PlanCatalogRepository;
  coupons: CouponService;
  terms: TermsService;
  configStore: ProviderConfigStore;
  /** Adapters bound to their current credentials (built per request by the composition root). */
  adapters: () => Promise<Partial<Record<PaymentProviderKey, PaymentProvider>>>;
  orders: OrderStore;
  events: PaymentEventStore;
  now?: () => Date;
  id?: () => string;
}

export class PaymentTermsError extends Error {
  constructor() { super("Terms must be accepted before paying"); this.name = "PaymentTermsError"; }
}

export class OrderService {
  private now: () => Date;
  private newId: () => string;
  constructor(private d: OrderDeps) {
    this.now = d.now ?? (() => new Date());
    let n = 0;
    this.newId = d.id ?? (() => `ord_${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 7)}`);
  }

  /** Is there at least one enabled, configured provider that can charge in the currency of this country's price tier? */
  async canCheckout(country: string | null | undefined): Promise<boolean> {
    const cat = await this.d.catalog.get();
    const tier = resolveTier(cat.tiers, country ?? "");
    const route = await routeProviders(this.d.configStore, await this.d.adapters(), { country: country ?? "", currency: tier.currency });
    return route.length > 0;
  }

  /** Price from the regional tier (data), coupon applied, then provider routing with fallback. */
  async createCheckout(req: CheckoutRequest): Promise<{ order: PaymentOrder; redirectUrl: string }> {
    if (!(await this.d.terms.hasAcceptedCurrent(req.userId))) throw new PaymentTermsError();
    const allAdapters = await this.d.adapters();
    const { key: idempotencyKey, dup } = await this.resumable(req, allAdapters);
    if (dup?.checkoutUrl) return { order: dup, redirectUrl: dup.checkoutUrl };

    const cat = await this.d.catalog.get();
    const tier = resolveTier(cat.tiers, req.country);
    const price = tier.prices[req.plan]?.[req.period === "monthly" ? "monthly" : "season"];
    if (price === undefined) throw new Error(`No price for ${req.plan}/${req.period} in tier ${tier.key}`);
    let amount = price;
    let couponCode: string | undefined;
    if (req.couponCode) {
      const c = await this.d.coupons.validate(req.couponCode, req.userId, req.plan, price);
      if (!c.ok) throw new Error(`Coupon rejected: ${c.reason}`);
      amount = c.totalMinor;
      couponCode = c.code;
    }

    const adapters = allAdapters;
    const route = await routeProviders(this.d.configStore, adapters, { country: req.country, currency: tier.currency, preferred: req.preferredProvider });
    if (!route.length) throw new ProviderUnavailableError("No payment provider available for this country/currency");

    const order: PaymentOrder = dup ?? {
      id: this.newId(), userId: req.userId, plan: req.plan, period: req.period, provider: route[0], status: "pending",
      amountMinor: amount, currency: tier.currency, country: req.country, idempotencyKey,
      couponCode, refundedMinor: 0, flags: [], createdAt: this.now(),
    };

    let lastErr: unknown;
    for (const key of route) {
      const a = adapters[key]!;
      try {
        const res = await a.createCheckout({ order: { ...order, provider: key }, email: req.email, successUrl: req.successUrl, cancelUrl: req.cancelUrl, description: `Uniplanr ${req.plan} (${req.period === "monthly" ? "monthly" : "season pass"})` });
        const saved: PaymentOrder = { ...order, provider: key, providerRef: res.providerRef, checkoutUrl: res.redirectUrl };
        await this.d.orders.put(saved);
        return { order: saved, redirectUrl: res.redirectUrl };
      } catch (e) {
        // Only availability-type failures fall through; a rejected request is not retried elsewhere blindly.
        if (e instanceof ProviderError && e.status && e.status < 500 && e.status !== 429) throw e;
        lastErr = e;
      }
    }
    throw new ProviderUnavailableError(`All providers failed: ${lastErr instanceof Error ? lastErr.message : "unknown"}`);
  }

  /**
   * Which order this request continues. The caller's key repeats for a while (one per user, plan and day), so a second click must not
   * create a second order: a pending order whose provider session is still open is handed back. An order whose checkout failed,
   * expired or was cancelled at the provider is dead: it is kept as it is (history, late webhooks) and the request moves on to the
   * next key in the series (`key`, `key#2`, `key#3`, ...), which makes a new order and therefore a new provider session.
   */
  private async resumable(req: CheckoutRequest, adapters: Partial<Record<PaymentProviderKey, PaymentProvider>>): Promise<{ key: string; dup: PaymentOrder | null }> {
    for (let attempt = 1; ; attempt++) {
      const key = attempt === 1 ? req.idempotencyKey : `${req.idempotencyKey}#${attempt}`;
      const dup = await this.d.orders.findByIdempotencyKey(req.userId, key);
      if (!dup || !(await this.sessionIsDead(dup, adapters[dup.provider]))) return { key, dup };
    }
  }

  private async sessionIsDead(order: PaymentOrder, adapter: PaymentProvider | undefined): Promise<boolean> {
    if (order.status === "failed") return true;
    if (order.status !== "pending" || !order.checkoutUrl || !adapter) return false;
    // The "failed/expired" webhook may never have arrived: ask the provider before sending the customer back to this session.
    let txn: Awaited<ReturnType<PaymentProvider["status"]>>;
    try { txn = await adapter.status(order); } catch { return false; } // provider unreachable: the session we have is the best answer
    if (txn?.status !== "failed") return false;
    await this.d.orders.put({ ...order, status: "failed" });
    return true;
  }

  /** Signature-verified, replay-safe. Provider-to-order matching by our id, else provider ref. */
  async handleWebhook(provider: PaymentProviderKey, req: { headers: Record<string, string | undefined>; rawBody: string }): Promise<WebhookOutcome> {
    const adapter = (await this.d.adapters())[provider];
    if (!adapter) return { handled: false, reason: "provider_disabled" };
    let ev: NormalizedEvent;
    try {
      ev = adapter.verifyWebhook(req, this.now());
    } catch (e) {
      if (e instanceof SignatureError) return { handled: false, reason: "bad_signature" };
      throw e;
    }
    if (ev.type === "ignored") return { handled: true, action: "ignored" };
    // Record only after verification so forged events cannot poison the dedupe table.
    if (!(await this.d.events.record(provider, ev.eventId, !ev.requiresConfirmation, this.now()))) return { handled: true, action: "duplicate" };

    const order = (ev.orderId ? await this.d.orders.get(ev.orderId) : null) ?? (ev.providerRef ? await this.d.orders.findByProviderRef(provider, ev.providerRef) : null);
    if (!order) return { handled: true, action: "order_not_found" };
    // An event counts as seen only once it has been handled. If handling throws, or the provider cannot confirm the payment yet,
    // the record is removed so the provider's retry is processed again (every branch of apply is safe to repeat).
    let action: "applied" | "ignored" | "amount_mismatch" | "unconfirmed";
    try {
      action = await this.apply(order, ev, adapter);
    } catch (e) {
      await this.d.events.forget(provider, ev.eventId).catch(() => undefined);
      throw e;
    }
    if (action === "unconfirmed") await this.d.events.forget(provider, ev.eventId);
    return { handled: true, action };
  }

  private async apply(order: PaymentOrder, ev: NormalizedEvent, adapter: PaymentProvider): Promise<"applied" | "ignored" | "amount_mismatch" | "unconfirmed"> {
    switch (ev.type) {
      case "payment_succeeded": {
        if (order.status === "paid" || order.status === "refunded" || order.status === "partially_refunded" || order.status === "disputed") return "ignored";
        let amount = ev.amountMinor;
        let currency = ev.currency;
        if (ev.requiresConfirmation) {
          const t = await adapter.status(order);
          if (!t || t.status !== "paid") return "unconfirmed";
          amount = t.amountMinor;
          currency = t.currency;
        }
        if (amount !== order.amountMinor || (currency && currency.toUpperCase() !== order.currency.toUpperCase())) {
          await this.d.orders.put({ ...order, flags: [...order.flags, "amount_mismatch"] });
          return "amount_mismatch";
        }
        await this.markPaid(order);
        return "applied";
      }
      case "payment_failed":
        if (order.status !== "pending") return "ignored"; // never downgrade a paid order
        await this.d.orders.put({ ...order, status: "failed" });
        return "applied";
      case "refund": {
        const total = Math.min(ev.refundAmountMinor ?? order.amountMinor, order.amountMinor);
        const refundedMinor = Math.max(order.refundedMinor, total);
        const status: OrderStatus = refundedMinor >= order.amountMinor ? "refunded" : "partially_refunded";
        await this.d.orders.put({ ...order, refundedMinor, status });
        if (status === "refunded") await this.d.billing.revokeSubscriptionForOrder(order.userId, order.id);
        return "applied";
      }
      case "dispute_opened":
        await this.d.orders.put({ ...order, status: "disputed" });
        return "applied";
      case "dispute_closed":
        // Won: back to paid. Lost: access revoked, order stays disputed for finance.
        if (ev.disputeWon) await this.d.orders.put({ ...order, status: "paid" });
        else await this.d.billing.revokeSubscriptionForOrder(order.userId, order.id);
        return "applied";
      default:
        return "ignored";
    }
  }

  /**
   * Access first, "paid" last. activateSubscription is idempotent per order, so if a later write fails the order stays
   * pending and the provider's retry (or reconcile) finishes the job. A paid order therefore always has its subscription.
   */
  private async markPaid(order: PaymentOrder) {
    await this.d.billing.activateSubscription({ userId: order.userId, plan: order.plan, periodKind: order.period, orderId: order.id });
    await this.d.orders.put({ ...order, status: "paid", paidAt: order.paidAt ?? this.now() });
    if (order.couponCode) await this.d.coupons.redeem(order.couponCode, order.userId, order.id);
  }

  /** GDPR export: the user's orders (no provider secrets exist on orders). */
  async exportUser(userId: string) {
    return { orders: await this.d.orders.listByUser(userId), terms: await this.d.terms.history(userId) };
  }

  /** Account deletion: orders are kept for tax with the user id replaced; checkout URLs are dropped. */
  async anonymizeUser(userId: string): Promise<number> {
    return this.d.orders.anonymize(userId);
  }

  async listOrders(f?: Parameters<OrderStore["list"]>[0]) {
    return this.d.orders.list(f);
  }

  async refund(orderId: string, amountMinor: number | null) {
    const order = await this.d.orders.get(orderId);
    if (!order) throw new Error("Order not found");
    if (!["paid", "partially_refunded"].includes(order.status)) throw new Error(`Cannot refund an order that is ${order.status}`);
    const remaining = order.amountMinor - order.refundedMinor;
    if (amountMinor !== null && (amountMinor <= 0 || amountMinor > remaining)) throw new Error("Invalid refund amount");
    const adapter = (await this.d.adapters())[order.provider];
    if (!adapter) throw new ProviderUnavailableError("Provider not configured");
    const r = await adapter.refund(order, amountMinor, `${order.id}-${order.refundedMinor}-${amountMinor ?? "full"}`);
    if (r.outcome === "manual") {
      await this.d.orders.put({ ...order, manualRefundRequired: true });
    }
    // Final status/access change happens when the provider's refund webhook arrives (source of truth).
    return r;
  }

  /**
   * Daily reconciliation: compare provider records with orders for [from,to).
   * Paid at the provider but pending here is applied (missed webhook);
   * everything else is reported for finance.
   */
  async reconcile(from: Date, to: Date) {
    const adapters = await this.d.adapters();
    const report = { checked: 0, healed: [] as string[], missingOrders: [] as string[], mismatches: [] as { orderId: string; reason: string }[], errors: [] as string[] };
    for (const [key, a] of Object.entries(adapters) as [PaymentProviderKey, PaymentProvider][]) {
      try {
        const txns = await a.reconcile({ from, to });
        for (const t of txns) {
          report.checked++;
          const order = (t.orderId ? await this.d.orders.get(t.orderId) : null) ?? (await this.d.orders.findByProviderRef(key, t.providerRef));
          if (!order) {
            if (t.status === "paid") report.missingOrders.push(`${key}:${t.providerRef}`);
            continue;
          }
          if (t.status === "paid" && order.status === "pending") {
            if (t.amountMinor === order.amountMinor && t.currency.toUpperCase() === order.currency) {
              await this.markPaid(order);
              report.healed.push(order.id);
            } else report.mismatches.push({ orderId: order.id, reason: "amount_or_currency" });
          } else if (t.status === "paid" && order.status === "paid") {
            // Heals an order marked paid whose subscription was never written (no-op when it exists, also after a revoke).
            await this.d.billing.activateSubscription({ userId: order.userId, plan: order.plan, periodKind: order.period, orderId: order.id });
          } else if (t.status === "paid" && order.status === "failed") report.mismatches.push({ orderId: order.id, reason: "paid_at_provider_failed_locally" });
          else if (t.status === "failed" && order.status === "paid") report.mismatches.push({ orderId: order.id, reason: "failed_at_provider_paid_locally" });
        }
        // Providers without a list API: verify stale pending orders one by one.
        for (const o of await this.d.orders.list({ status: "pending", provider: key, from, to })) {
          if (txns.some((t) => t.providerRef === o.providerRef)) continue;
          const t = await a.status(o);
          if (t?.status === "paid" && t.amountMinor === o.amountMinor && t.currency.toUpperCase() === o.currency) {
            await this.markPaid(o);
            report.healed.push(o.id);
          }
        }
      } catch (e) {
        report.errors.push(`${key}: ${e instanceof Error ? e.message : "error"}`);
      }
    }
    return report;
  }
}
