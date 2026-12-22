import { selectModule } from "../_shared/select";
import { createBillingFake } from "./fake";
import { createBillingReal } from "./real";
export type { BillingApi, ConsumeDocumentSlotInput } from "./api";
export { fixtureEntitlements, fixturePlans } from "./fixtures";
export const getBilling = selectModule("billing", { fake: () => createBillingFake(), real: createBillingReal });
/**
 * Public API of the billing module. Other modules import ONLY from here.
 * Server-only: never import from client components (it reaches credential code).
 */
export { BillingService, createInMemoryBilling, upgradeHint, NEVER } from "./service";
export type { BillingDeps } from "./service";
export { createFakeBilling } from "./testing";
export { DEFAULT_PLAN_CATALOG, resolveTier } from "./plans";
export * from "./stores";
export { CouponService, InMemoryCouponStore } from "./coupons";
export type { Coupon, CouponResult } from "./coupons";
export { TermsService, InMemoryTermsStore, TERMS_VERSIONS, CURRENT_TERMS_VERSION, assertCopyCompliant } from "./terms";
export type {
  BudgetCheck, DocumentSlotResult, Entitlements, PeriodKind, PlanCatalog, PlanConfig, PlanKey, PriceTier,
  Subscription, UpgradeFeature, UpgradeHint, UsageRecord, UsageRecordInput,
} from "./types";

// Payments
export type {
  CheckoutInput, CheckoutResult, HttpFn, NormalizedEvent, OrderStatus, PaymentOrder, PaymentProvider, PaymentProviderKey,
  ProviderCapabilities, ProviderCredentials, ProviderMode, ProviderTxn, RefundResult,
} from "./payments/types";
export { ProviderError, ProviderUnavailableError, SignatureError } from "./payments/types";
export { getPortalVault, createAdvisorReveal } from "./real";
export { OrderService, InMemoryOrderStore, InMemoryPaymentEvents, PaymentTermsError } from "./payments/orders";
export type { CheckoutRequest, OrderStore, PaymentEventStore, WebhookOutcome } from "./payments/orders";
export { ProviderConfigService, InMemoryProviderConfigStore, credentialsFromEnv } from "./payments/config";
export type { ProviderSettings, ProviderConfigStore } from "./payments/config";
export { routeProviders } from "./payments/router";
export { createStripe } from "./payments/providers/stripe";
export { createPaystack } from "./payments/providers/paystack";
export { createFlutterwave } from "./payments/providers/flutterwave";
export { createRemita } from "./payments/providers/remita";
export { fetchHttp } from "./payments/util";
export { createBudgetPort } from "./budget-port";
export type { BudgetPort, GatewayUsage } from "./budget-port";
export { BillingAdmin } from "./admin";
export { createBillingParticipant } from "./participant";
export type { BillingDataParticipant } from "./participant";
export { createBillingFake } from "./fake";
export { configureBilling, handleWebhook, getDataParticipant, setBillingAuditSink } from "./configure";
export { createBillingReal, getBillingRuntime, setBillingRuntime } from "./real";
export { createRuntime, createPrismaRuntime, memoryStores, prismaStores } from "./runtime";
export type { BillingRuntime, RuntimeStores, AuditEntry } from "./runtime";
