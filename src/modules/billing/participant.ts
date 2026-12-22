import type { OrderService } from "./payments/orders";

/** Structural match for accounts' DataParticipant; billing does not import accounts. */
export interface BillingDataParticipant {
  name: "billing";
  export(userId: string): Promise<unknown>;
  delete(userId: string): Promise<void>;
}

/**
 * Register at app start-up: getAccounts().registerParticipant(createBillingParticipant({ orders, vault })).
 * Delete anonymises orders (kept for tax) and purges any shared portal access first.
 */
export function createBillingParticipant(d: {
  orders: OrderService;
  vault: { purgeForStudent(userId: string, why: "account_deleted"): Promise<number> };
}): BillingDataParticipant {
  return {
    name: "billing",
    export: (userId) => d.orders.exportUser(userId),
    delete: async (userId) => {
      await d.vault.purgeForStudent(userId, "account_deleted");
      await d.orders.anonymizeUser(userId);
    },
  };
}
