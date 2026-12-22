/** Coupons on the real `coupon` table (the demo list is only for fake mode). */
import { AppError, type PlanKey } from "@/contracts";
import type { AdminContext } from "../guard";
import type * as T from "../types";
import type { SqlTx } from "../sql-audit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createSqlBillingOverrides(db: SqlTx) {
  const coupons = async (): Promise<T.CouponRow[]> => {
    const rows = await db.$queryRawUnsafe<Record<string, unknown>[]>("SELECT code, percent_off, max_redemptions, redeemed_count, expires_at, plan_keys, active FROM coupon WHERE percent_off IS NOT NULL ORDER BY created_at DESC LIMIT 200");
    return rows.map((r) => ({ code: String(r.code), percentOff: Number(r.percent_off), maxRedemptions: r.max_redemptions == null ? null : Number(r.max_redemptions), redeemed: Number(r.redeemed_count ?? 0),
      expiresAt: r.expires_at ? new Date(String(r.expires_at)).toISOString() : null, plans: ((r.plan_keys as string[] | null) ?? []) as PlanKey[], active: !!r.active }));
  };
  return {
    coupons,
    async saveCoupon(ctx: AdminContext, c: Omit<T.CouponRow, "redeemed">) {
      if (c.percentOff < 1 || c.percentOff > 100) throw new AppError("validation_failed", "Percent must be 1-100", { details: { field: "percentOff" } });
      const code = c.code.trim().toUpperCase();
      const before = (await coupons()).find((x) => x.code === code);
      await db.$executeRawUnsafe(
        `INSERT INTO coupon (id, code, percent_off, plan_keys, expires_at, max_redemptions, active, created_by) VALUES (gen_random_uuid(), $1, $2, $3::text[], $4::timestamptz, $5, $6, $7::uuid)
         ON CONFLICT (code) DO UPDATE SET percent_off = EXCLUDED.percent_off, plan_keys = EXCLUDED.plan_keys, expires_at = EXCLUDED.expires_at, max_redemptions = EXCLUDED.max_redemptions, active = EXCLUDED.active`,
        code, c.percentOff, c.plans, c.expiresAt, c.maxRedemptions, c.active, UUID.test(ctx.actor.userId) ? ctx.actor.userId : null);
      await ctx.write(before ? "coupons.update" : "coupons.create", { type: "coupon", id: code }, { before, after: c });
    },
  };
}
