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

export class CouponService {
  private coupons = new Map<string, Coupon>();
  /** code -> orderId -> userId (idempotent per order). */
  private redemptions = new Map<string, Map<string, string>>();
  constructor(private now: () => Date = () => new Date()) {}

  upsert(c: Coupon) {
    if (!Number.isInteger(c.percentOff) || c.percentOff < 1 || c.percentOff > 100) throw new Error("percentOff must be 1..100");
    this.coupons.set(c.code.toUpperCase(), { ...c, code: c.code.toUpperCase() });
  }

  validate(code: string, userId: string, plan: "pro" | "premium", amountMinor: number): CouponResult {
    const c = this.coupons.get(code.trim().toUpperCase());
    if (!c) return { ok: false, reason: "unknown" };
    if (!c.active) return { ok: false, reason: "inactive" };
    if (c.expiresAt && c.expiresAt <= this.now()) return { ok: false, reason: "expired" };
    if (c.plans.length && !c.plans.includes(plan)) return { ok: false, reason: "not_applicable" };
    const used = this.redemptions.get(c.code) ?? new Map<string, string>();
    if ([...used.values()].includes(userId)) return { ok: false, reason: "already_used" };
    if (c.maxRedemptions !== null && used.size >= c.maxRedemptions) return { ok: false, reason: "exhausted" };
    const discountMinor = Math.floor((amountMinor * c.percentOff) / 100);
    return { ok: true, code: c.code, percentOff: c.percentOff, discountMinor, totalMinor: amountMinor - discountMinor };
  }

  /** Called when the order is paid. Replays for the same order do not consume another use. */
  redeem(code: string, userId: string, orderId: string): boolean {
    const key = code.trim().toUpperCase();
    const c = this.coupons.get(key);
    if (!c) return false;
    const m = this.redemptions.get(key) ?? new Map<string, string>();
    this.redemptions.set(key, m);
    if (m.has(orderId)) return true;
    if (c.maxRedemptions !== null && m.size >= c.maxRedemptions) return false;
    m.set(orderId, userId);
    return true;
  }
}
