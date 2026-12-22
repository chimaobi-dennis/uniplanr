import type { DocumentTarget as DocTarget } from "@/contracts";
import type { PlanCatalog, PlanConfig, PlanKey, Subscription, UsageRecord } from "./types";
import { DEFAULT_PLAN_CATALOG } from "./plans";

export interface PlanCatalogRepository {
  get(): Promise<PlanCatalog>;
  /** Admin edit of one plan (validated by the caller). */
  update(config: PlanConfig): Promise<void>;
  setAiAccessMode(mode: "open" | "limited"): Promise<void>;
  /** Admin edit of the default (global) price tier, in minor units. Omitted fields are left alone. */
  setDefaultPrices(plan: Exclude<PlanKey, "free">, prices: { monthly?: number; season?: number }): Promise<void>;
}

export interface SubscriptionStore {
  /** Active subscriptions for the user (caller picks the best at `now`). */
  listForUser(userId: string): Promise<Subscription[]>;
  put(sub: Subscription): Promise<void>;
}

export interface UsageStore {
  /** Idempotent by ref: returns false if the ref was already recorded. */
  insert(record: UsageRecord): Promise<boolean>;
  list(userId: string, kind: "llm" | "sms", from: Date, to: Date): Promise<UsageRecord[]>;
  listAll(from: Date, to: Date): Promise<UsageRecord[]>;
}

export interface SlotEntry {
  id: string;
  userId: string;
  targetType: DocTarget["type"];
  targetId: string;
  docType: string;
  consumedAt: Date;
  revisionsUsed: number;
}

export interface DocumentSlotStore {
  find(userId: string, target: DocTarget, docType: string): Promise<SlotEntry | null>;
  /**
   * ATOMIC: counts entries consumed in [from, to) (to = null: all time) plus
   * `extra`, and inserts only if count < limit (limit null = unlimited).
   * A Postgres implementation does this in one transaction with a unique key
   * on (userId, targetType, targetId, docType).
   */
  consumeAtomic(
    entry: Omit<SlotEntry, "revisionsUsed">,
    window: { from: Date; to: Date | null },
    limit: number | null,
  ): Promise<{ status: "consumed" | "already_consumed" | "limit_reached"; entry?: SlotEntry; used: number }>;
  countInWindow(userId: string, from: Date, to: Date | null): Promise<number>;
  incrementRevision(userId: string, target: DocTarget, docType: string, max: number): Promise<SlotEntry | "exhausted" | "no_slot">;
}

export interface GrantStore {
  /** Admin grants (e.g. compensation for legacy credits): extra document slots until expiry. */
  addDocuments(userId: string, count: number, expiresAt: Date | null): Promise<void>;
  extraDocuments(userId: string, now: Date): Promise<number>;
}

export interface OfferStore {
  /** Returns true the first time per (user, period key), false afterwards. */
  markOffered(userId: string, periodKey: string): Promise<boolean>;
}

export class InMemoryPlanCatalog implements PlanCatalogRepository {
  constructor(public catalog: PlanCatalog = structuredClone(DEFAULT_PLAN_CATALOG)) {}
  async get() {
    return this.catalog;
  }
  async update(config: PlanConfig) {
    this.catalog.plans[config.key] = config;
  }
  async setDefaultPrices(plan: Exclude<PlanKey, "free">, prices: { monthly?: number; season?: number }) {
    const tier = this.catalog.tiers.find((t) => t.countries.length === 0) ?? this.catalog.tiers[0];
    if (!tier) return;
    const cur = (tier.prices[plan] ??= { monthly: 0, season: 0 });
    if (prices.monthly !== undefined) cur.monthly = prices.monthly;
    if (prices.season !== undefined) cur.season = prices.season;
  }
  async setAiAccessMode(mode: "open" | "limited") {
    this.catalog.aiAccessMode = mode;
  }
}

export class InMemorySubscriptions implements SubscriptionStore {
  private subs = new Map<string, Subscription>();
  async listForUser(userId: string) {
    return [...this.subs.values()].filter((s) => s.userId === userId);
  }
  async put(sub: Subscription) {
    this.subs.set(sub.id, sub);
  }
}

export class InMemoryUsage implements UsageStore {
  private rows = new Map<string, UsageRecord>();
  async insert(r: UsageRecord) {
    const k = `${r.userId}/${r.kind}/${r.ref}`;
    if (this.rows.has(k)) return false;
    this.rows.set(k, r);
    return true;
  }
  async list(userId: string, kind: "llm" | "sms", from: Date, to: Date) {
    return [...this.rows.values()].filter((r) => r.userId === userId && r.kind === kind && r.at >= from && r.at < to);
  }
  async listAll(from: Date, to: Date) {
    return [...this.rows.values()].filter((r) => r.at >= from && r.at < to);
  }
}

export class InMemorySlots implements DocumentSlotStore {
  private rows = new Map<string, SlotEntry>();
  private key = (u: string, t: DocTarget, d: string) => `${u}|${t.type}|${t.id}|${d}`;
  async find(u: string, t: DocTarget, d: string) {
    return this.rows.get(this.key(u, t, d)) ?? null;
  }
  async countInWindow(userId: string, from: Date, to: Date | null) {
    return [...this.rows.values()].filter((e) => e.userId === userId && e.consumedAt >= from && (!to || e.consumedAt < to)).length;
  }
  // Synchronous body between read and write: atomic in a single-threaded runtime.
  async consumeAtomic(entry: Omit<SlotEntry, "revisionsUsed">, window: { from: Date; to: Date | null }, limit: number | null) {
    const k = this.key(entry.userId, { type: entry.targetType, id: entry.targetId }, entry.docType);
    const existing = this.rows.get(k);
    const used = [...this.rows.values()].filter(
      (e) => e.userId === entry.userId && e.consumedAt >= window.from && (!window.to || e.consumedAt < window.to),
    ).length;
    if (existing) return { status: "already_consumed" as const, entry: existing, used };
    if (limit !== null && used >= limit) return { status: "limit_reached" as const, used };
    const row: SlotEntry = { ...entry, revisionsUsed: 0 };
    this.rows.set(k, row);
    return { status: "consumed" as const, entry: row, used: used + 1 };
  }
  async incrementRevision(u: string, t: DocTarget, d: string, max: number) {
    const e = this.rows.get(this.key(u, t, d));
    if (!e) return "no_slot" as const;
    if (e.revisionsUsed >= max) return "exhausted" as const;
    e.revisionsUsed += 1;
    return e;
  }
}

export class InMemoryGrants implements GrantStore {
  private rows: { userId: string; count: number; expiresAt: Date | null }[] = [];
  async addDocuments(userId: string, count: number, expiresAt: Date | null) {
    this.rows.push({ userId, count, expiresAt });
  }
  async extraDocuments(userId: string, now: Date) {
    return this.rows.filter((r) => r.userId === userId && (!r.expiresAt || r.expiresAt > now)).reduce((n, r) => n + r.count, 0);
  }
}

export class InMemoryOffers implements OfferStore {
  private seen = new Set<string>();
  async markOffered(userId: string, periodKey: string) {
    const k = `${userId}|${periodKey}`;
    if (this.seen.has(k)) return false;
    this.seen.add(k);
    return true;
  }
}
