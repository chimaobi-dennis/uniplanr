/**
 * Ports from the admin console to the other modules. Structural on purpose: the admin module never imports another
 * module's internals, and the composition root (`configureAdmin(deps)`) hands in whatever `deps.apis.<module>` exposes.
 * Each port has a local in-memory implementation (the services over `store.ts`) used by tests and fake mode, and an
 * adapter in `adapters.ts` for the real module. Adapters are duck-typed: a missing method means "not available yet"
 * and the screen falls back to the local implementation (and says so).
 */
import type { PlanKey, PaymentProviderKey, Role } from "@/contracts";
import type * as T from "./types";
import type { AiConfigRepo, ProviderConfigRepo } from "./config-repos";

/** Subset of AccountsApi the admin console calls. */
export interface AccountsPort {
  getSession?(): Promise<unknown>;
  getAccessSubject?(): Promise<{ userId: string; roles: Role[]; authenticatedAt: string; twoFactorVerified: boolean; impersonatedBy?: string } | null>;
  createInvite?(i: { email: string; roles: Role[]; name?: string }): Promise<{ inviteUrl: string }>;
  setUserRoles?(userId: string, roles: Role[], reason: string): Promise<void>;
  forceLogout?(userId: string, reason: string): Promise<void>;
  startImpersonation?(i: { targetUserId: string; reason: string; ttlMinutes?: number }): Promise<{ expiresAt: string }>;
  endImpersonation?(): Promise<void>;
  exportUserData?(userId: string): Promise<{ downloadUrl: string }>;
  deleteUser?(userId: string): Promise<void>;
}

/** Subset of WS-L's BillingAdmin. */
export interface BillingAdminPort {
  listPlans?(): Promise<unknown>;
  /** Plans plus price tiers as stored. */
  catalog?(): Promise<{ plans: Record<string, { key: string; name: string; documents: { limit: number | null; revisionsPerDocument: number; lifetime?: boolean }; smsMonthlyCap: number; aiBudgetMicroUsd: number; features: Record<string, boolean> }>; tiers: { key: string; currency: string; countries: string[]; prices: Record<string, { monthly: number; season: number }> }[] }>;
  setPlanPrices?(key: "pro" | "premium", prices: { monthly?: number; season?: number }): Promise<void>;
  updatePlan?(key: string, patch: Record<string, unknown>): Promise<unknown>;
  listOrders?(filter?: Record<string, unknown>): Promise<unknown[]>;
  refund?(orderId: string, amountMinor: number | null): Promise<unknown>;
  grantDocumentSlots?(userId: string, n: number, expiresAt?: string): Promise<unknown>;
  grantPlanTime?(userId: string, plan: string, days: number): Promise<unknown>;
  setProviderKeys?(actorId: string, provider: string, mode: "test" | "live", keys: Record<string, string | undefined>): Promise<unknown>;
  updateProviderSettings?(actorId: string, s: Record<string, unknown>): Promise<unknown>;
  providerStatus?(): Promise<unknown>;
  testConnection?(provider: string): Promise<{ ok: boolean } & Record<string, unknown>>;
}

/** Subset of WS-N's createAiAdmin(). Every mutating method takes the actor id string first. */
export interface AiAdminPort {
  listProviders?(): Promise<unknown[]>;
  testProvider?(providerId: string, providerModelId?: string): Promise<unknown>;
  listModels?(): Promise<unknown[]>;
  setModelStatus?(actor: string, id: string, status: string): Promise<unknown>;
  testModel?(actor: string, modelId: string, taskKey: string): Promise<unknown>;
  draftRoute?(actor: string, taskKey: string, config: Record<string, unknown>, note?: string): Promise<unknown>;
  promoteRoute?(actor: string, taskKey: string, version: number, opts?: { force?: boolean; reason?: string }): Promise<unknown>;
  rollbackRoute?(actor: string, taskKey: string, toVersion?: number): Promise<unknown>;
  listRouteVersions?(taskKey: string): Promise<unknown[]>;
  getSettings?(): Promise<Record<string, unknown>>;
  setKillSwitch?(actor: string, on: boolean, reason?: string): Promise<unknown>;
  usageSummary?(f: { groupBy: "task" | "model" | "plan" | "provider" }): Promise<{ key: string; calls: number; costMicroUsd: number }[]>;
  health?(): Promise<{ models: { modelId: string; calls: number; errorRate: number; p95LatencyMs: number }[]; breakers?: unknown }>;
}

/** Subset of WS-M's documents advisor API. */
export interface DocumentsAdvisorPort {
  advisorList?(advisorId: string): Promise<{ grant: { id: string; studentId?: string }; title: string; docType: string; review: { state: string; reason?: string } }[]>;
  advisorRead?(advisorId: string, grantId: string): Promise<{ title: string; body?: string; versionId?: string; fileUrl?: string; review: { state: string } }>;
  advisorSetReview?(advisorId: string, grantId: string, state: T.DocReviewState, reason?: string): Promise<unknown>;
}

/** Chat transcripts, for the audited conversations viewer (WS-G). */
export interface ChatReadPort {
  listConversations?(userId: string): Promise<{ id: string; startedAt: string; summary?: string }[]>;
  getTranscript?(conversationId: string): Promise<{ at: string; role: string; text: string }[]>;
}

export interface ExternalPorts {
  /** Admin-owned persistence for AI registry/routes and payment provider settings (set when a database is configured). */
  repos?: { ai: AiConfigRepo; providers: ProviderConfigRepo };
  accounts?: AccountsPort;
  billing?: BillingAdminPort;
  ai?: AiAdminPort;
  documents?: DocumentsAdvisorPort;
  /** Shared portal logins (student-shared, encrypted). Absent until the vault is wired: reveals are refused, never faked. */
  portalVault?: { reveal(studentId: string, advisorId: string, opts: { reason: string; twoFactorVerified: boolean }): Promise<string> };
  chat?: ChatReadPort;
}

export type { PlanKey, PaymentProviderKey };

/**
 * Find a port on a module's API object. WS owners can expose it as `api.admin` (preferred), or the API object itself may carry the methods.
 * Returns undefined when nothing usable is there.
 */
export function pickPort<P extends object>(api: unknown, probe: keyof P & string): P | undefined {
  if (!api || typeof api !== "object") return undefined;
  const o = api as Record<string, unknown>;
  const nested = o.admin as Record<string, unknown> | undefined;
  if (nested && typeof nested[probe] === "function") return nested as unknown as P;
  if (typeof o[probe] === "function") return o as unknown as P;
  return undefined;
}
