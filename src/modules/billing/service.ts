import type { DocumentTarget } from "../../contracts/document-context";
import {
  InMemoryGrants, InMemoryOffers, InMemoryPlanCatalog, InMemorySlots, InMemorySubscriptions, InMemoryUsage,
  type DocumentSlotStore, type GrantStore, type OfferStore, type PlanCatalogRepository, type SubscriptionStore, type UsageStore,
} from "./stores";
import {
  UsageRecordInput,
  type BudgetCheck, type DocumentSlotResult, type Entitlements, type PeriodKind, type PlanConfig, type PlanKey,
  type Subscription, type UpgradeFeature, type UpgradeHint, type UsageRecord,
} from "./types";

export interface BillingDeps {
  catalog: PlanCatalogRepository;
  subscriptions: SubscriptionStore;
  usage: UsageStore;
  slots: DocumentSlotStore;
  grants: GrantStore;
  offers: OfferStore;
  now?: () => Date;
  id?: () => string;
  /** Subscription lengths in days (data, can be moved to the catalog later). */
  monthlyDays?: number;
  seasonDays?: number;
}

/** Lifetime allowances (Free starter document) report this as `resetsAt`. */
export const NEVER = new Date("9999-12-31T00:00:00.000Z");
const RANK: Record<PlanKey, number> = { free: 0, pro: 1, premium: 2 };

const startOfMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const nextMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));

export function upgradeHint(feature: UpgradeFeature, requiredPlan: "pro" | "premium" = "pro"): UpgradeHint {
  const reasons: Record<UpgradeFeature, string> = {
    scholarshipMatching: "Scholarship matching and tracking are part of Pro.",
    aiDocuments: "AI document writing is part of Pro.",
    documents: "You have used all document slots in your plan period.",
    advisor: "A human advisor is part of Premium.",
    sms: "SMS reminders are part of Pro; you will still get email and in-app reminders.",
    aiBudget: "Your monthly AI budget is used up; the plan and your documents stay available.",
  };
  return { feature, reason: reasons[feature], requiredPlan, ctaHref: "/upgrade" };
}

export class BillingService {
  private now: () => Date;
  private newId: () => string;
  constructor(private d: BillingDeps) {
    this.now = d.now ?? (() => new Date());
    let n = 0;
    this.newId = d.id ?? (() => `bill_${Date.now().toString(36)}_${(n++).toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
  }

  private async activeSubscription(userId: string): Promise<Subscription | null> {
    const now = this.now();
    const live = (await this.d.subscriptions.listForUser(userId)).filter(
      (s) => s.status !== "expired" && s.startsAt <= now && now < s.endsAt,
    );
    live.sort((a, b) => RANK[b.plan] - RANK[a.plan] || b.endsAt.getTime() - a.endsAt.getTime());
    return live[0] ?? null;
  }

  private async resolve(userId: string): Promise<{ plan: PlanConfig; sub: Subscription | null; mode: "open" | "limited" }> {
    const cat = await this.d.catalog.get();
    const sub = await this.activeSubscription(userId);
    return { plan: cat.plans[sub?.plan ?? "free"], sub, mode: cat.aiAccessMode };
  }

  private docWindow(sub: Subscription | null, plan: PlanConfig) {
    if (!sub || plan.documents.lifetime) return { from: new Date(0), to: null as Date | null };
    return { from: sub.startsAt, to: sub.endsAt };
  }

  async getEntitlements(userId: string): Promise<Entitlements> {
    const now = this.now();
    const { plan, sub, mode } = await this.resolve(userId);
    const from = startOfMonth(now);
    const to = nextMonth(now);

    const llm = await this.d.usage.list(userId, "llm", from, to);
    const used = llm.reduce((n, r) => n + r.costMicroUsd, 0);
    const limit = plan.aiBudgetMicroUsd;
    const remaining = Math.max(0, limit - used);

    const sms = await this.d.usage.list(userId, "sms", from, to);
    const smsUsed = sms.reduce((n, r) => n + r.units, 0);

    const win = this.docWindow(sub, plan);
    const extra = plan.documents.limit === null ? 0 : await this.d.grants.extraDocuments(userId, now);
    const docLimit = plan.documents.limit === null ? null : plan.documents.limit + extra;
    const docUsed = await this.d.slots.countInWindow(userId, win.from, win.to);

    return {
      userId,
      plan: plan.key,
      periodEndsAt: sub ? sub.endsAt.toISOString() : null,
      aiAccessMode: mode,
      features: { ...plan.features },
      aiBudget: {
        limitMicroUsd: limit,
        usedMicroUsd: used,
        remainingMicroUsd: remaining,
        resetsAt: to.toISOString(),
        exhausted: remaining <= 0,
      },
      documents: {
        limit: docLimit,
        used: docUsed,
        remaining: docLimit === null ? null : Math.max(0, docLimit - docUsed),
        resetsAt: (win.to ?? NEVER).toISOString(),
        revisionsPerDocument: plan.documents.revisionsPerDocument,
      },
      channels: {
        email: true,
        inApp: true,
        sms: plan.smsMonthlyCap > 0,
        smsMonthlyCap: plan.smsMonthlyCap,
        smsUsed,
        smsResetsAt: to.toISOString(),
      },
    };
  }

  /**
   * Called before every LLM call. Never cuts a running answer: the call that
   * crosses the line completes; the next check degrades to knowledge-base and
   * template answers. The upgrade offer is returned once per budget period.
   */
  async checkBudget(userId: string, estimateMicroUsd = 0): Promise<BudgetCheck> {
    void estimateMicroUsd; // by design only an already-exhausted budget blocks a call
    const e = await this.getEntitlements(userId);
    if (e.aiAccessMode === "open" || !e.aiBudget.exhausted) {
      return { allowed: true, degrade: false, upgradeOffer: null };
    }
    let upgradeOffer: BudgetCheck["upgradeOffer"] = null;
    if (e.plan !== "premium") {
      const first = await this.d.offers.markOffered(userId, `ai:${e.aiBudget.resetsAt}`);
      if (first) {
        const requiredPlan = e.plan === "free" ? "pro" : "premium";
        upgradeOffer = { requiredPlan, message: upgradeHint("aiBudget", requiredPlan).reason };
      }
    }
    return { allowed: false, degrade: true, upgradeOffer };
  }

  /** Idempotent by `ref`: a replay returns null and does not double count. */
  async recordUsage(input: UsageRecordInput): Promise<UsageRecord | null> {
    const parsed = UsageRecordInput.parse(input);
    const { plan } = await this.resolve(parsed.userId);
    const rec: UsageRecord = { ...parsed, id: this.newId(), plan: plan.key, at: parsed.at ?? this.now() };
    return (await this.d.usage.insert(rec)) ? rec : null;
  }

  /** SMS gate for WS-K: sms plan flag and monthly cap. */
  async canSendSms(userId: string): Promise<boolean> {
    const { channels } = await this.getEntitlements(userId);
    return channels.sms && channels.smsUsed < channels.smsMonthlyCap;
  }

  /**
   * Consumed on the first draft of a (target, docType), never on opening the
   * editor. Atomic in the store and idempotent: the same slot is never charged twice.
   */
  async consumeDocumentSlot(userId: string, target: DocumentTarget, docType: string): Promise<DocumentSlotResult> {
    const { plan, sub } = await this.resolve(userId);
    const e = await this.getEntitlements(userId);
    if (e.documents.limit === 0) return { ok: false, alreadyConsumed: false, remaining: 0, reason: "not_entitled" };
    const win = this.docWindow(sub, plan);
    const r = await this.d.slots.consumeAtomic(
      { id: this.newId(), userId, targetType: target.type, targetId: target.id, docType, consumedAt: this.now() },
      win,
      e.documents.limit,
    );
    if (r.status === "limit_reached") return { ok: false, alreadyConsumed: false, remaining: 0, reason: "limit_reached" };
    return {
      ok: true,
      alreadyConsumed: r.status === "already_consumed",
      remaining: e.documents.limit === null ? null : Math.max(0, e.documents.limit - r.used),
    };
  }

  /** Revision allowance per document; the slot must already exist. */
  async consumeRevision(userId: string, target: DocumentTarget, docType: string) {
    const { plan } = await this.resolve(userId);
    const max = plan.documents.revisionsPerDocument;
    const r = await this.d.slots.incrementRevision(userId, target, docType, max);
    if (r === "no_slot") return { ok: false as const, reason: "no_slot" as const };
    if (r === "exhausted") return { ok: false as const, reason: "revisions_exhausted" as const, upgrade: upgradeHint("documents", plan.key === "pro" ? "premium" : "pro") };
    return { ok: true as const, revisionsLeft: max - r.revisionsUsed };
  }

  /** Gate helper for tools: returns an upgrade hint instead of data when a feature is off. */
  async requireFeature(userId: string, feature: keyof Entitlements["features"]): Promise<{ ok: true } | { ok: false; upgrade: UpgradeHint }> {
    const e = await this.getEntitlements(userId);
    if (e.features[feature]) return { ok: true };
    const premiumOnly = feature === "advisor" || feature === "documentReview";
    return { ok: false, upgrade: upgradeHint(feature === "documentReview" ? "advisor" : feature, premiumOnly ? "premium" : "pro") };
  }

  /** Called by the payment layer when an order is paid (or by admin grants / legacy ETL). */
  async activateSubscription(p: {
    userId: string; plan: "pro" | "premium"; periodKind: PeriodKind; orderId?: string;
    source?: Subscription["source"]; startsAt?: Date; endsAt?: Date; days?: number;
  }): Promise<Subscription> {
    const startsAt = p.startsAt ?? this.now();
    const days = p.days ?? (p.periodKind === "season_pass" ? (this.d.seasonDays ?? 240) : (this.d.monthlyDays ?? 30));
    const sub: Subscription = {
      id: this.newId(), userId: p.userId, plan: p.plan, periodKind: p.periodKind,
      startsAt, endsAt: p.endsAt ?? new Date(startsAt.getTime() + days * 86_400_000),
      status: "active", orderId: p.orderId, source: p.source ?? "payment",
    };
    // Idempotent per order: a replayed webhook must not extend access.
    if (p.orderId) {
      const dup = (await this.d.subscriptions.listForUser(p.userId)).find((s) => s.orderId === p.orderId);
      if (dup) return dup;
    }
    await this.d.subscriptions.put(sub);
    return sub;
  }

  async revokeSubscriptionForOrder(userId: string, orderId: string): Promise<void> {
    for (const s of await this.d.subscriptions.listForUser(userId)) {
      if (s.orderId === orderId) await this.d.subscriptions.put({ ...s, status: "expired", endsAt: this.now() });
    }
  }

  /** Admin grant, e.g. compensating a legacy-credit holder with extra document slots. */
  async grantDocuments(userId: string, count: number, expiresAt: Date | null = null) {
    await this.d.grants.addDocuments(userId, count, expiresAt);
  }

  /** Cost dashboard data (E8): per plan, user, feature and kind (including SMS). */
  async costSummary(from: Date, to: Date) {
    const rows = await this.d.usage.listAll(from, to);
    const acc = (key: (r: UsageRecord) => string) => {
      const m: Record<string, { costMicroUsd: number; calls: number }> = {};
      for (const r of rows) {
        const x = (m[key(r)] ??= { costMicroUsd: 0, calls: 0 });
        x.costMicroUsd += r.costMicroUsd;
        x.calls += 1;
      }
      return m;
    };
    return {
      totalMicroUsd: rows.reduce((n, r) => n + r.costMicroUsd, 0),
      byPlan: acc((r) => r.plan),
      byUser: acc((r) => r.userId),
      byFeature: acc((r) => r.feature),
      byKind: acc((r) => r.kind),
    };
  }
}

export function createInMemoryBilling(overrides: Partial<BillingDeps> = {}) {
  const catalog = new InMemoryPlanCatalog();
  const deps: BillingDeps = {
    catalog,
    subscriptions: new InMemorySubscriptions(),
    usage: new InMemoryUsage(),
    slots: new InMemorySlots(),
    grants: new InMemoryGrants(),
    offers: new InMemoryOffers(),
    ...overrides,
  };
  return { billing: new BillingService(deps), deps, catalog: deps.catalog as InMemoryPlanCatalog };
}
