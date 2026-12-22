import { describe, expect, it } from "vitest";
import { testKeyring, PortalVault, InMemoryPortalAccessStore } from "../../lib/crypto";
import { createBillingParticipant } from "./participant";
import { OrderService, InMemoryOrderStore, InMemoryPaymentEvents } from "./payments/orders";
import { InMemoryProviderConfigStore } from "./payments/config";
import { CouponService } from "./coupons";
import { TermsService } from "./terms";
import { createFakeBilling } from "./testing";
import type { PaymentOrder } from "./payments/types";

describe("billing data participant", () => {
  it("exports orders, then anonymises orders and purges the vault on delete", async () => {
    const fake = createFakeBilling();
    const orders = new InMemoryOrderStore();
    const o: PaymentOrder = { id: "o1", userId: "u1", plan: "pro", period: "monthly", provider: "stripe", status: "paid", amountMinor: 900, currency: "USD", country: "SE", idempotencyKey: "k", refundedMinor: 0, flags: [], createdAt: new Date(), checkoutUrl: "https://pay" };
    await orders.put(o);
    const svc = new OrderService({ billing: fake.billing, catalog: fake.deps.catalog, coupons: new CouponService(), terms: new TermsService(), configStore: new InMemoryProviderConfigStore(), adapters: async () => ({}), orders, events: new InMemoryPaymentEvents() });
    const store = new InMemoryPortalAccessStore();
    const vault = new PortalVault({ store, keyring: testKeyring(), assignedAdvisorId: async () => null, audit: () => {} });
    await vault.share("u1", "a1", { username: "x", password: "y" }, { expiresAt: new Date(Date.now() + 1e7), consentVersion: "v1" });
    const p = createBillingParticipant({ orders: svc, vault });
    expect(((await p.export("u1")) as { orders: unknown[] }).orders).toHaveLength(1);
    await p.delete("u1");
    expect(await store.get("u1", "a1")).toBeNull();
    expect((await orders.get("o1"))).toMatchObject({ userId: "deleted:o1", amountMinor: 900, checkoutUrl: undefined });
    expect(await orders.listByUser("u1")).toHaveLength(0);
  });
});
