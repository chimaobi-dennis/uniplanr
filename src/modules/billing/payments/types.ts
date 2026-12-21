import type { PaymentProviderKey, ProviderCapabilities } from "../types";

export type { PaymentProviderKey, ProviderCapabilities };
export type ProviderMode = "test" | "live";

export type OrderStatus = "pending" | "paid" | "failed" | "refunded" | "partially_refunded" | "disputed";

/** One order model for every provider. Webhooks are the source of truth. */
export interface PaymentOrder {
  id: string;
  userId: string;
  plan: "pro" | "premium";
  period: "monthly" | "season_pass";
  provider: PaymentProviderKey;
  providerRef?: string;
  status: OrderStatus;
  amountMinor: number;
  currency: string;
  country: string;
  idempotencyKey: string;
  couponCode?: string;
  refundedMinor: number;
  checkoutUrl?: string;
  /** Provider cannot refund via API: an admin must refund in the dashboard. */
  manualRefundRequired?: boolean;
  /** Set when a paid event disagreed with the order (amount/currency). */
  flags: string[];
  createdAt: Date;
  paidAt?: Date;
}

export interface ProviderCredentials {
  mode: ProviderMode;
  secretKey: string;
  webhookSecret?: string;
  publicKey?: string;
  /** Provider-specific extras (Remita merchantId, serviceTypeId, ...). */
  extra?: Record<string, string>;
}

export interface HttpRequest {
  method: "GET" | "POST";
  url: string;
  headers: Record<string, string>;
  body?: string;
}
export interface HttpResponse {
  status: number;
  body: string;
}
/** Injected so adapters never touch the network in tests. */
export type HttpFn = (req: HttpRequest) => Promise<HttpResponse>;

export interface CheckoutInput {
  order: PaymentOrder;
  email: string;
  successUrl: string;
  cancelUrl: string;
  description: string;
}
export interface CheckoutResult {
  providerRef: string;
  redirectUrl: string;
}

export type NormalizedEventType =
  | "payment_succeeded"
  | "payment_failed"
  | "refund"
  | "dispute_opened"
  | "dispute_closed"
  | "ignored";

export interface NormalizedEvent {
  provider: PaymentProviderKey;
  /** Dedupe key unique per provider (replay-safe). */
  eventId: string;
  type: NormalizedEventType;
  /** Our order id when the provider echoes it; otherwise match on providerRef. */
  orderId?: string;
  providerRef?: string;
  amountMinor?: number;
  currency?: string;
  /** For refund events: cumulative refunded amount if known, else this refund's amount. */
  refundAmountMinor?: number;
  disputeWon?: boolean;
  /** Provider gives no verifiable signature: never act on the body, confirm via status() first. */
  requiresConfirmation?: boolean;
}

export type ProviderTxnStatus = "paid" | "failed" | "pending" | "refunded" | "partially_refunded" | "abandoned";
export interface ProviderTxn {
  providerRef: string;
  orderId?: string;
  status: ProviderTxnStatus;
  amountMinor: number;
  currency: string;
}

export interface RefundResult {
  /** manual = provider has no refund API; admin must act in the dashboard. */
  outcome: "submitted" | "manual";
  providerRefundRef?: string;
}

export class SignatureError extends Error {
  constructor(msg = "Invalid webhook signature") {
    super(msg);
    this.name = "SignatureError";
  }
}
export class ProviderUnavailableError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "ProviderUnavailableError";
  }
}
export class ProviderError extends Error {
  constructor(msg: string, public status?: number) {
    super(msg);
    this.name = "ProviderError";
  }
}

export interface PaymentProvider {
  readonly key: PaymentProviderKey;
  capabilities(): ProviderCapabilities;
  createCheckout(input: CheckoutInput): Promise<CheckoutResult>;
  /** Throws SignatureError. `now` is injected for tolerance checks. */
  verifyWebhook(req: { headers: Record<string, string | undefined>; rawBody: string }, now: Date): NormalizedEvent;
  refund(order: PaymentOrder, amountMinor: number | null, idempotencyKey: string): Promise<RefundResult>;
  status(order: PaymentOrder): Promise<ProviderTxn | null>;
  reconcile(range: { from: Date; to: Date }): Promise<ProviderTxn[]>;
  /** Harmless authenticated call. */
  testConnection(): Promise<{ ok: boolean; mode?: ProviderMode; detail?: string }>;
}

export type ProviderFactory = (creds: ProviderCredentials, http: HttpFn) => PaymentProvider;
