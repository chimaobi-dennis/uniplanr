import { mapPaymentStatus } from "../mapping/enums";
import type { EtlStep } from "../types";
import { str } from "../util";
import { runRowStep, track } from "./shared";

/** payment_orders -> payment_order (history). Statuses normalised; legacy coupon codes kept as text. */
export const paymentsStep: EtlStep = {
  name: "payment_orders",
  legacyTable: "payment_orders",
  run: (ctx) =>
    runRowStep(ctx, "payment_order", "payment_orders", (row, result) => {
      const status = mapPaymentStatus(row.status as never);
      track(result, status);
      if (!row.user_id) return { kind: "quarantine", reason: "missing_user" };
      return {
        kind: "migrate",
        data: {
          userLegacyId: String(row.user_id), status: status.value, planRef: str(row, "plan_id"), providerRef: str(row, "session_id") ?? str(row, "sessionId"),
          couponCode: str(row, "coupon_code"), discount: row.discount_amount ?? null, createdAt: row.created_at ?? null,
        },
      };
    }),
};
