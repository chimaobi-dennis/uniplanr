import type {
  BudgetCheck, CheckoutSession, ConsumeDocumentSlotInputSchema, DocumentSlotResult, Entitlements, Plan, PlanKey, UsageRecord,
} from "@/contracts";
import type { z } from "zod";
import type { BillingAdmin } from "./admin";

export type ConsumeDocumentSlotInput = z.infer<typeof ConsumeDocumentSlotInputSchema>;

export interface BillingApi {
  /** Staff console facade (real mode only): plans, orders, refunds, provider status. RBAC and audit are the admin module's job. */
  readonly admin?: BillingAdmin;
  getEntitlements(userId: string): Promise<Entitlements>;
  checkBudget(userId: string, estimateMicroUsd: number): Promise<BudgetCheck>;
  recordUsage(record: Omit<UsageRecord, "id"> & { id?: string }): Promise<void>;
  /** Atomic and idempotent: a slot is consumed on first draft of a target+type, not on opening the editor. */
  consumeDocumentSlot(input: ConsumeDocumentSlotInput): Promise<DocumentSlotResult>;
  /** With a country (or null for none), only the prices of the one tier that visitor pays in; with no argument, every tier. */
  listPlans(country?: string | null): Promise<Plan[]>;
  /** The current terms and whether this user has accepted them. Payment is refused until they have. */
  termsStatus(userId: string): Promise<{ version: string; title: string; sections: { heading: string; body: string }[]; accepted: boolean }>;
  acceptTerms(userId: string, context: string): Promise<void>;
  /** Whether any payment provider can take a payment for this country. When false, checkout is not offered. */
  paymentsAvailable(country?: string | null): Promise<boolean>;
  createCheckout(userId: string, plan: Exclude<PlanKey, "free">, period: "monthly" | "season_pass", country?: string): Promise<CheckoutSession>;
}
