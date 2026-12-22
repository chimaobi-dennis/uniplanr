import type {
  BudgetCheck, CheckoutSession, ConsumeDocumentSlotInputSchema, DocumentSlotResult, Entitlements, Plan, PlanKey, UsageRecord,
} from "@/contracts";
import type { z } from "zod";

export type ConsumeDocumentSlotInput = z.infer<typeof ConsumeDocumentSlotInputSchema>;

export interface BillingApi {
  getEntitlements(userId: string): Promise<Entitlements>;
  checkBudget(userId: string, estimateMicroUsd: number): Promise<BudgetCheck>;
  recordUsage(record: Omit<UsageRecord, "id"> & { id?: string }): Promise<void>;
  /** Atomic and idempotent: a slot is consumed on first draft of a target+type, not on opening the editor. */
  consumeDocumentSlot(input: ConsumeDocumentSlotInput): Promise<DocumentSlotResult>;
  listPlans(): Promise<Plan[]>;
  createCheckout(userId: string, plan: Exclude<PlanKey, "free">, period: "monthly" | "season_pass", country?: string): Promise<CheckoutSession>;
}
