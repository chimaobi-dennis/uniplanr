export interface Coupon {
  code: string;
  percentOff: number; // 1..100
  expiresAt: Date | null;
  /** null = unlimited. */
  maxRedemptions: number | null;
  /** Restrict to plans; empty = any. */
  plans: ("pro" | "premium")[];
  active: boolean;
}

export type CouponResult =
  | { ok: true; code: string; percentOff: number; discountMinor: number; totalMinor: number }
  | { ok: false; reason: "unknown" | "inactive" | "expired" | "exhausted" | "not_applicable" | "already_used" };

export interface CouponStore {
  get(code: string): Promise<Coupon | null>;
  put(c: Coupon): Promise<void>;
  /** Users who redeemed (one entry per order). */
  redemptions(code: string): Promise<{ orderId: string; userId: string }[]>;
  /** ATOMIC and idempotent per orderId; false when the usage cap is already reached. */
  redeem(code: string, orderId: string, userId: string): Promise<boolean>;
}

export class InMemoryCouponStore implements CouponStore {
  private coupons = new Map<string, Coupon>();
  private used = new Map<string, Map<string, string>>();
  async get(code: string) { return this.coupons.get(code) ?? null; }
  async put(c: Coupon) { this.coupons.set(c.code, c); }
  async redemptions(code: string) { return [...(this.used.get(code) ?? new Map<string, string>())].map(([orderId, userId]) => ({ orderId, userId })); }
  async redeem(code: string, orderId: string, userId: string) {
    const c = this.coupons.get(code);
    if (!c) return false;
    const m = this.used.get(code) ?? new Map<string, string>();
    this.used.set(code, m);
    if (m.has(orderId)) return true;
    if (c.maxRedemptions !== null && m.size >= c.maxRedemptions) return false;
    m.set(orderId, userId);
    return true;
  }
}

const norm = (code: string) => code.trim().toUpperCase();

export class CouponService {
  constructor(private now: () => Date = () => new Date(), private store: CouponStore = new InMemoryCouponStore()) {}

  async upsert(c: Coupon) {
    if (!Number.isInteger(c.percentOff) || c.percentOff < 1 || c.percentOff > 100) throw new Error("percentOff must be 1..100");
    await this.store.put({ ...c, code: norm(c.code) });
  }

  async validate(code: string, userId: string, plan: "pro" | "premium", amountMinor: number): Promise<CouponResult> {
    const c = await this.store.get(norm(code));
    if (!c) return { ok: false, reason: "unknown" };
    if (!c.active) return { ok: false, reason: "inactive" };
    if (c.expiresAt && c.expiresAt <= this.now()) return { ok: false, reason: "expired" };
    if (c.plans.length && !c.plans.includes(plan)) return { ok: false, reason: "not_applicable" };
    const used = await this.store.redemptions(c.code);
    if (used.some((r) => r.userId === userId)) return { ok: false, reason: "already_used" };
    if (c.maxRedemptions !== null && used.length >= c.maxRedemptions) return { ok: false, reason: "exhausted" };
    const discountMinor = Math.floor((amountMinor * c.percentOff) / 100);
    return { ok: true, code: c.code, percentOff: c.percentOff, discountMinor, totalMinor: amountMinor - discountMinor };
  }

  /** Called when the order is paid. Replays for the same order do not consume another use. */
  redeem(code: string, userId: string, orderId: string): Promise<boolean> {
    return this.store.redeem(norm(code), orderId, userId);
  }
}
