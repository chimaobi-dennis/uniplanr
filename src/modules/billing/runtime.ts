import { randomUUID } from "node:crypto";
import { InMemoryPortalAccessStore, PortalVault, keyringFromEnv, type Keyring, type PortalAccessStore, type VaultAuditEvent } from "@/lib/crypto";
import { BillingAdmin } from "./admin";
import { CouponService, InMemoryCouponStore, type CouponStore } from "./coupons";
import { PrismaPlanCatalog, PrismaSubscriptions } from "./db/plans";
import { PrismaCoupons, PrismaOrders, PrismaPaymentEvents, PrismaProviderConfig, PrismaTerms } from "./db/payments";
import { PrismaGrants, PrismaOffers, PrismaSlots, PrismaUsage } from "./db/usage";
import { PrismaPortalAccess, assignedAdvisorId } from "./db/vault";
import type { Db } from "./db/util";
import { InMemoryOrderStore, InMemoryPaymentEvents, OrderService, type OrderStore, type PaymentEventStore } from "./payments/orders";
import { InMemoryProviderConfigStore, ProviderConfigService, type ConfigAudit, type ProviderConfigStore } from "./payments/config";
import { createFlutterwave } from "./payments/providers/flutterwave";
import { createPaystack } from "./payments/providers/paystack";
import { createRemita } from "./payments/providers/remita";
import { createStripe } from "./payments/providers/stripe";
import type { HttpFn, PaymentProvider, PaymentProviderKey, ProviderFactory } from "./payments/types";
import { fetchHttp } from "./payments/util";
import { BillingService } from "./service";
import {
  InMemoryGrants, InMemoryOffers, InMemoryPlanCatalog, InMemorySlots, InMemorySubscriptions, InMemoryUsage,
  type DocumentSlotStore, type GrantStore, type OfferStore, type PlanCatalogRepository, type SubscriptionStore, type UsageStore,
} from "./stores";
import { InMemoryTermsStore, TermsService, type TermsStore } from "./terms";

export interface RuntimeStores {
  catalog: PlanCatalogRepository;
  subscriptions: SubscriptionStore;
  usage: UsageStore;
  slots: DocumentSlotStore;
  grants: GrantStore;
  offers: OfferStore;
  orders: OrderStore;
  events: PaymentEventStore;
  configStore: ProviderConfigStore;
  coupons: CouponStore;
  terms: TermsStore;
  portal: PortalAccessStore;
}

export const memoryStores = (): RuntimeStores => ({
  catalog: new InMemoryPlanCatalog(), subscriptions: new InMemorySubscriptions(), usage: new InMemoryUsage(), slots: new InMemorySlots(),
  grants: new InMemoryGrants(), offers: new InMemoryOffers(), orders: new InMemoryOrderStore(), events: new InMemoryPaymentEvents(),
  configStore: new InMemoryProviderConfigStore(), coupons: new InMemoryCouponStore(), terms: new InMemoryTermsStore(), portal: new InMemoryPortalAccessStore(),
});

export const prismaStores = (db: Db): RuntimeStores => ({
  catalog: new PrismaPlanCatalog(db), subscriptions: new PrismaSubscriptions(db), usage: new PrismaUsage(db), slots: new PrismaSlots(db),
  grants: new PrismaGrants(db), offers: new PrismaOffers(db), orders: new PrismaOrders(db), events: new PrismaPaymentEvents(db),
  configStore: new PrismaProviderConfig(db), coupons: new PrismaCoupons(db), terms: new PrismaTerms(db), portal: new PrismaPortalAccess(db),
});

export type AuditEntry = ({ source: "vault" } & VaultAuditEvent) | ({ source: "provider_config" } & ConfigAudit);

export interface RuntimeOptions {
  stores: RuntimeStores;
  /** Master keys, resolved lazily so the app boots without them; anything that needs them then fails with a clear error. */
  keyring?: () => Keyring;
  http?: HttpFn;
  now?: () => Date;
  /** Order and subscription ids. Real databases need uuids. */
  id?: () => string;
  env?: Record<string, string | undefined>;
  contact?: (userId: string) => Promise<{ email: string; country: string | null } | null>;
  assignedAdvisorId?: (studentId: string) => Promise<string | null>;
  audit?: (e: AuditEntry) => void | Promise<void>;
  notifyStudentOfReveal?: (studentId: string, applicationId: string, advisorId: string) => void | Promise<void>;
  /** Test seam: replace provider adapters. */
  providerFactories?: Partial<Record<PaymentProviderKey, ProviderFactory>>;
}

export const PROVIDER_FACTORIES: Record<PaymentProviderKey, ProviderFactory> = {
  stripe: createStripe, paystack: createPaystack, flutterwave: createFlutterwave, remita: createRemita,
};

export function createRuntime(o: RuntimeOptions) {
  const s = o.stores;
  const now = o.now ?? (() => new Date());
  const id = o.id ?? randomUUID;
  const http = o.http ?? fetchHttp;
  const audit = o.audit ?? (() => undefined);
  const env = o.env ?? process.env;
  let ring: Keyring | undefined;
  const need = (): Keyring => (ring ??= (o.keyring ?? (() => keyringFromEnv(env)))());
  const keyring = { get currentKeyId() { return need().currentKeyId; }, get keys() { return need().keys; } } as Keyring;

  const billing = new BillingService({ catalog: s.catalog, subscriptions: s.subscriptions, usage: s.usage, slots: s.slots, grants: s.grants, offers: s.offers, now, id });
  const coupons = new CouponService(now, s.coupons);
  const terms = new TermsService(now, undefined, s.terms);
  const providers = new ProviderConfigService({ store: s.configStore, keyring, audit: (e) => audit({ source: "provider_config", ...e }), env, now });
  const factories = { ...PROVIDER_FACTORIES, ...o.providerFactories };

  const adapters = async () => {
    const out: Partial<Record<PaymentProviderKey, PaymentProvider>> = {};
    for (const p of Object.keys(factories) as PaymentProviderKey[]) {
      const creds = await providers.getProviderConfig(p);
      if (creds) out[p] = factories[p](creds, http);
    }
    return out;
  };

  const orders = new OrderService({ billing, catalog: s.catalog, coupons, terms, configStore: s.configStore, adapters, orders: s.orders, events: s.events, now, id });
  const vault = new PortalVault({
    store: s.portal, keyring, now, assignedAdvisorId: o.assignedAdvisorId ?? (async () => null),
    audit: (e) => audit({ source: "vault", ...e }), notifyStudentOfReveal: o.notifyStudentOfReveal,
  });
  const admin = new BillingAdmin({ billing, orders, providers, catalog: s.catalog, adapters });
  return { billing, orders, coupons, terms, providers, vault, admin, stores: s, adapters, now, id, contact: o.contact ?? (async () => null) };
}

export type BillingRuntime = ReturnType<typeof createRuntime>;

/** Prisma-backed runtime from a generated client. */
export function createPrismaRuntime(db: Db, o: Omit<RuntimeOptions, "stores"> = {}) {
  return createRuntime({
    ...o,
    stores: prismaStores(db),
    assignedAdvisorId: o.assignedAdvisorId ?? ((studentId) => assignedAdvisorId(db, studentId)),
    contact: o.contact ?? (async (userId) => {
      const u = await db.user.findUnique({ where: { id: userId }, select: { email: true, country: true } });
      return u ? { email: u.email, country: u.country } : null;
    }),
  });
}
