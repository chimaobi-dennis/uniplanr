import type { Coupon, CouponStore } from "../coupons";
import type { ProviderConfigStore, ProviderSettings, StoredCredentials } from "../payments/config";
import type { OrderStore, PaymentEventStore } from "../payments/orders";
import type { OrderStatus, PaymentOrder, PaymentProviderKey, ProviderMode } from "../payments/types";
import type { TermsAcceptance, TermsStore } from "../terms";
import { bytes, isUuid, needUuid, text, type Db } from "./util";

type OrderRow = Awaited<ReturnType<Db["paymentOrder"]["findMany"]>>[number] & { plan: { key: string } | null };

function toOrder(r: OrderRow): PaymentOrder {
  const meta = (r.metadata ?? {}) as { period?: string };
  return {
    id: r.id, userId: r.userId, plan: (r.plan?.key === "premium" ? "premium" : "pro"), period: meta.period === "season_pass" ? "season_pass" : "monthly",
    provider: (r.provider ?? "stripe") as PaymentProviderKey, providerRef: r.providerRef ?? undefined, status: r.status as OrderStatus,
    amountMinor: r.amountMinor, currency: r.currency, country: r.country ?? "", idempotencyKey: r.idempotencyKey, couponCode: r.couponCode ?? undefined,
    refundedMinor: r.refundedMinor, checkoutUrl: r.checkoutUrl ?? undefined, manualRefundRequired: r.manualRefundRequired || undefined,
    flags: r.flags, createdAt: r.createdAt, paidAt: r.paidAt ?? undefined,
  };
}

const TOMBSTONE_EMAIL = "deleted-user@uniplanr.invalid";

export class PrismaOrders implements OrderStore {
  constructor(private db: Db) {}
  private inc = { plan: { select: { key: true } } } as const;

  async get(id: string) {
    if (!isUuid(id)) return null;
    const r = await this.db.paymentOrder.findUnique({ where: { id }, include: this.inc });
    return r ? toOrder(r) : null;
  }
  async findByIdempotencyKey(userId: string, key: string) {
    if (!isUuid(userId)) return null;
    const r = await this.db.paymentOrder.findFirst({ where: { userId, idempotencyKey: key }, include: this.inc });
    return r ? toOrder(r) : null;
  }
  async findByProviderRef(provider: PaymentProviderKey, ref: string) {
    const r = await this.db.paymentOrder.findFirst({ where: { provider, providerRef: ref }, include: this.inc });
    return r ? toOrder(r) : null;
  }
  async put(o: PaymentOrder) {
    const plan = await this.db.plan.findUnique({ where: { key: o.plan }, select: { id: true } });
    const coupon = o.couponCode ? await this.db.coupon.findUnique({ where: { code: o.couponCode }, select: { id: true } }) : null;
    const data = {
      userId: needUuid(o.userId, "userId"), planId: plan?.id ?? null, couponId: coupon?.id ?? null, provider: o.provider, providerRef: o.providerRef ?? null,
      status: o.status, amountMinor: o.amountMinor, currency: o.currency, refundedMinor: o.refundedMinor, idempotencyKey: o.idempotencyKey,
      metadata: { period: o.period }, flags: o.flags, country: o.country || null, couponCode: o.couponCode ?? null,
      manualRefundRequired: o.manualRefundRequired ?? false, checkoutUrl: o.checkoutUrl ?? null, paidAt: o.paidAt ?? null,
    };
    await this.db.paymentOrder.upsert({ where: { id: needUuid(o.id, "order id") }, create: { id: o.id, createdAt: o.createdAt, ...data }, update: data });
  }
  async listByUser(userId: string) {
    if (!isUuid(userId)) return [];
    return (await this.db.paymentOrder.findMany({ where: { userId }, include: this.inc, orderBy: { createdAt: "asc" } })).map(toOrder);
  }
  async list(f: { status?: OrderStatus; from?: Date; to?: Date; provider?: PaymentProviderKey } = {}) {
    const rows = await this.db.paymentOrder.findMany({
      where: { ...(f.status ? { status: f.status } : {}), ...(f.provider ? { provider: f.provider } : {}), ...(f.from || f.to ? { createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lt: f.to } : {}) } } : {}) },
      include: this.inc, orderBy: { createdAt: "asc" },
    });
    return rows.map(toOrder);
  }
  /** Orders must outlive the user (tax): re-point them at a tombstone user and drop what identifies the buyer. */
  async anonymize(userId: string) {
    if (!isUuid(userId)) return 0;
    const t = await this.db.user.upsert({ where: { email: TOMBSTONE_EMAIL }, create: { email: TOMBSTONE_EMAIL, name: "Deleted user", status: "inactive" }, update: {} });
    const r = await this.db.paymentOrder.updateMany({ where: { userId }, data: { userId: t.id, checkoutUrl: null, metadata: {} } });
    return r.count;
  }
}

export class PrismaPaymentEvents implements PaymentEventStore {
  constructor(private db: Db) {}
  async record(provider: PaymentProviderKey, eventId: string, signatureVerified: boolean, at: Date) {
    const r = await this.db.paymentEvent.createMany({ skipDuplicates: true, data: [{ provider, eventId, type: "webhook", payload: {}, signatureVerified, receivedAt: at, processedAt: at }] });
    return r.count === 1;
  }
  async forget(provider: PaymentProviderKey, eventId: string) {
    await this.db.paymentEvent.deleteMany({ where: { provider, eventId } });
  }
}

type ConfigRow = Awaited<ReturnType<Db["paymentProviderConfig"]["findMany"]>>[number];
const settingsOf = (r: ConfigRow): ProviderSettings => ({ provider: r.provider as PaymentProviderKey, mode: r.mode, enabled: r.enabled, priority: r.priority, countries: r.countries, currencies: r.currencies });

export class PrismaProviderConfig implements ProviderConfigStore {
  constructor(private db: Db) {}

  async getSettings(provider: PaymentProviderKey) {
    const rows = await this.db.paymentProviderConfig.findMany({ where: { provider }, orderBy: { updatedAt: "desc" } });
    const r = rows.find((x) => x.enabled) ?? rows.find((x) => x.mode === "test") ?? rows[0];
    return r ? settingsOf(r) : null;
  }
  async putSettings(s: ProviderSettings) {
    const data = { enabled: s.enabled, priority: s.priority, countries: s.countries, currencies: s.currencies };
    if (s.enabled) {
      const row = await this.db.paymentProviderConfig.findUnique({ where: { provider_mode: { provider: s.provider, mode: s.mode } }, select: { credentialsCiphertext: true } });
      if (!row?.credentialsCiphertext) throw new Error(`Save ${s.provider} (${s.mode}) credentials before enabling it`);
    }
    await this.db.$transaction(async (tx) => {
      // One active mode per provider: enabling live disables the test row (and vice versa).
      if (s.enabled) await tx.paymentProviderConfig.updateMany({ where: { provider: s.provider, mode: { not: s.mode } }, data: { enabled: false } });
      // Not upsert(): ON CONFLICT checks the proposed insert row against provider_enabled_needs_credentials first.
      const n = await tx.paymentProviderConfig.updateMany({ where: { provider: s.provider, mode: s.mode }, data });
      if (n.count === 0) await tx.paymentProviderConfig.create({ data: { provider: s.provider, mode: s.mode, ...data } });
    });
  }
  async listSettings() {
    const rows = await this.db.paymentProviderConfig.findMany({ orderBy: { updatedAt: "desc" } });
    const seen = new Map<string, ConfigRow>();
    for (const r of rows) {
      const cur = seen.get(r.provider);
      if (!cur || (!cur.enabled && r.enabled)) seen.set(r.provider, r);
    }
    return [...seen.values()].map(settingsOf);
  }
  async getCredentials(provider: PaymentProviderKey, mode: ProviderMode): Promise<StoredCredentials | null> {
    const r = await this.db.paymentProviderConfig.findUnique({ where: { provider_mode: { provider, mode } } });
    return r?.credentialsCiphertext ? this.cred(r) : null;
  }
  private cred(r: ConfigRow): StoredCredentials {
    const hint = ((r.routing ?? {}) as { hint?: string }).hint ?? "";
    return { provider: r.provider as PaymentProviderKey, mode: r.mode, ciphertext: text(r.credentialsCiphertext!), hint, updatedAt: r.credentialsUpdatedAt ?? r.updatedAt, updatedBy: r.credentialsUpdatedBy ?? "" };
  }
  async putCredentials(c: StoredCredentials) {
    const kid = (JSON.parse(c.ciphertext) as { kid: string }).kid;
    const data = {
      credentialsCiphertext: bytes(c.ciphertext), keyId: kid, credentialsUpdatedAt: c.updatedAt,
      credentialsUpdatedBy: isUuid(c.updatedBy) ? c.updatedBy : null, routing: { hint: c.hint },
    };
    await this.db.paymentProviderConfig.upsert({ where: { provider_mode: { provider: c.provider, mode: c.mode } }, create: { provider: c.provider, mode: c.mode, ...data }, update: data });
  }
  async listCredentials() {
    const rows = await this.db.paymentProviderConfig.findMany({ where: { credentialsCiphertext: { not: null } } });
    return rows.map((r) => this.cred(r));
  }
}

export class PrismaCoupons implements CouponStore {
  constructor(private db: Db) {}
  async get(code: string): Promise<Coupon | null> {
    const r = await this.db.coupon.findUnique({ where: { code } });
    if (!r || r.percentOff === null) return null;
    return { code: r.code, percentOff: r.percentOff, expiresAt: r.expiresAt, maxRedemptions: r.maxRedemptions, plans: r.planKeys.filter((k): k is "pro" | "premium" => k === "pro" || k === "premium"), active: r.active };
  }
  async put(c: Coupon) {
    const data = { percentOff: c.percentOff, expiresAt: c.expiresAt, maxRedemptions: c.maxRedemptions, planKeys: c.plans, active: c.active };
    await this.db.coupon.upsert({ where: { code: c.code }, create: { code: c.code, ...data }, update: data });
  }
  async redemptions(code: string) {
    const rows = await this.db.couponRedemption.findMany({ where: { coupon: { code } }, select: { orderId: true, userId: true } });
    return rows;
  }
  async redeem(code: string, orderId: string, userId: string) {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.couponRedemption.findUnique({ where: { orderId } });
      if (existing) return true;
      // Cap check and increment in one statement so concurrent redemptions cannot overshoot.
      const n = await tx.$executeRaw`UPDATE coupon SET redeemed_count = redeemed_count + 1 WHERE code = ${code} AND active AND (max_redemptions IS NULL OR redeemed_count < max_redemptions)`;
      if (n === 0) return false;
      const c = await tx.coupon.findUniqueOrThrow({ where: { code }, select: { id: true } });
      await tx.couponRedemption.create({ data: { couponId: c.id, orderId, userId } });
      return true;
    });
  }
}

export class PrismaTerms implements TermsStore {
  constructor(private db: Db) {}
  private map(r: { userId: string | null; version: string; createdAt: Date; context: unknown }): TermsAcceptance {
    return { userId: r.userId ?? "", version: r.version, acceptedAt: r.createdAt, context: String((r.context as { context?: string } | null)?.context ?? "") };
  }
  async find(userId: string, version: string) {
    if (!isUuid(userId)) return null;
    const r = await this.db.consentLog.findFirst({ where: { userId, kind: "terms", version, granted: true } });
    return r ? this.map(r) : null;
  }
  async add(row: TermsAcceptance) {
    await this.db.consentLog.create({ data: { userId: needUuid(row.userId, "userId"), kind: "terms", version: row.version, granted: true, context: { context: row.context }, createdAt: row.acceptedAt } });
  }
  async history(userId: string) {
    if (!isUuid(userId)) return [];
    return (await this.db.consentLog.findMany({ where: { userId, kind: "terms", granted: true }, orderBy: { createdAt: "asc" } })).map((r) => this.map(r));
  }
}
