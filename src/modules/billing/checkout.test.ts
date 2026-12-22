// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { createBillingReal } from "./real";
import { setBillingRuntime } from "./real";
import { createRuntime, memoryStores } from "./runtime";
import { PaymentTermsError } from "./payments/orders";
import type { PaymentProvider } from "./payments/types";

const fakeStripe: PaymentProvider = {
  key: "stripe",
  capabilities: () => ({ currencies: ["USD", "NGN"], countries: [], methods: ["card"] }),
  createCheckout: async ({ order }) => ({ providerRef: `cs_${order.id}`, redirectUrl: "https://pay.example.test/session" }),
  verifyWebhook: () => { throw new Error("unused"); }, refund: async () => { throw new Error("unused"); },
  status: async () => null, reconcile: async () => [], testConnection: async () => ({ ok: true }),
};
const rt = (env: Record<string, string> = {}) => createRuntime({
  stores: memoryStores(), env, contact: async (id) => ({ email: `${id}@example.test`, country: null }),
  providerFactories: { stripe: () => fakeStripe }, id: () => crypto.randomUUID(),
});
afterEach(() => setBillingRuntime(null));

describe("student checkout through the billing API", () => {
  it("says payments are unavailable until a provider is enabled, and refuses to create a checkout", async () => {
    setBillingRuntime(rt());
    const b = createBillingReal();
    expect(await b.paymentsAvailable(null)).toBe(false);
    await b.acceptTerms("u1", "checkout");
    await expect(b.createCheckout("u1", "pro", "monthly")).rejects.toMatchObject({ name: "ProviderUnavailableError" });
  });

  it("with a provider enabled: terms gate first, then a checkout URL; acceptance is recorded once", async () => {
    const runtime = rt({ STRIPE_SECRET_KEY: "sk_test_abcdefgh" });
    await runtime.stores.configStore.putSettings({ provider: "stripe", mode: "test", enabled: true, priority: 1, currencies: [], countries: [], methods: [] } as never);
    setBillingRuntime(runtime);
    const b = createBillingReal();
    expect(await b.paymentsAvailable(null)).toBe(true);
    expect((await b.termsStatus("u1")).accepted).toBe(false);
    await expect(b.createCheckout("u1", "pro", "monthly")).rejects.toBeInstanceOf(PaymentTermsError);
    await b.acceptTerms("u1", "checkout"); await b.acceptTerms("u1", "checkout");
    const t = await b.termsStatus("u1");
    expect(t.accepted).toBe(true);
    expect(t.sections.length).toBeGreaterThan(0);
    expect((await runtime.terms.history("u1")).length).toBe(1);
    const s = await b.createCheckout("u1", "pro", "monthly");
    expect(s).toMatchObject({ provider: "stripe", redirectUrl: "https://pay.example.test/session" });
  });

  it("lists the prices of the one tier a visitor pays in", async () => {
    setBillingRuntime(rt());
    const b = createBillingReal();
    const ng = (await b.listPlans("NG")).find((p) => p.key === "pro")!;
    expect(new Set(ng.prices.map((p) => p.price.currency))).toEqual(new Set(["NGN"]));
    const other = (await b.listPlans("SE")).find((p) => p.key === "pro")!;
    expect(new Set(other.prices.map((p) => p.price.currency))).toEqual(new Set(["USD"]));
    expect((await b.listPlans(null)).find((p) => p.key === "pro")!.prices.every((p) => p.price.currency === "USD")).toBe(true);
    expect((await b.listPlans()).find((p) => p.key === "pro")!.prices.length).toBeGreaterThan(other.prices.length); // staff: every tier
    expect((await b.listPlans("NG")).find((p) => p.key === "free")!.prices).toEqual([]);
  });
});
