/** Admin-domain shapes. Fake data sources return these; real adapters map peers' services onto them. */
import type { PlanKey, Role, PaymentProviderKey, TaskKey } from "@/contracts";

export type UserStatus = "active" | "suspended" | "pending_invite" | "deleted";
export interface AdminUser {
  id: string; email: string; name: string; roles: Role[]; status: UserStatus; plan: PlanKey;
  country: string; nationality: string; intake: string; profileCompleteness: number;
  lastActiveAt: string; createdAt: string; advisorId: string | null;
  emailVerified: boolean; phoneVerified: boolean; phone?: string;
  /** Extra plan time / document slots granted by staff (compensation for legacy students etc.). */
  grants: Grant[];
  mergedInto?: string;
}
export interface Grant { id: string; kind: "plan_time" | "document_slots" | "ai_budget"; amount: number; unit: "days" | "slots" | "microUsd"; plan?: PlanKey; reason: string; by: string; at: string; revokedAt?: string }
export interface Note { id: string; userId: string; authorId: string; body: string; at: string; internal: true }

export interface UserFilter {
  q?: string; role?: Role; status?: UserStatus; plan?: PlanKey; country?: string; nationality?: string; intake?: string;
  minCompleteness?: number; activeSince?: string; advisorId?: string; emailVerified?: boolean; phoneVerified?: boolean;
}
export interface UserPage { items: AdminUser[]; total: number; nextCursor: string | null; tookMs: number }

export type ExportFormat = "csv" | "xlsx" | "pdf";
export interface ExportResult { filename: string; mime: string; /** csv text, or base64 for binary formats */ body: string; encoding: "utf8" | "base64"; rows: number; columns: string[] }

export interface GdprRequest { id: string; userId: string; kind: "export" | "delete"; status: "queued" | "confirmed_once" | "confirmed" | "done" | "rejected"; requestedAt: string; dueBy: string; firstConfirmBy?: string; confirmedBy?: string }
export interface ImpersonationSession { id: string; adminId: string; targetId: string; reason: string; startedAt: string; expiresAt: string; endedAt?: string }

export interface Segment { role?: Role; plan?: PlanKey; country?: string; intake?: string; advisorId?: string }
export interface SegmentSendResult { dryRun: boolean; recipients: number; suppressed: { noConsent: number; planGate: number; suspended: number }; sample: { id: string; name: string }[]; channel: "email" | "in_app" | "sms"; campaignId?: string }

// advisors
export interface Assignment { advisorId: string; studentId: string; since: string; slaDueAt: string | null; milestone: "intake" | "documents" | "applications" | "decisions" | "visa" }
export interface ThreadMessage { id: string; studentId: string; from: "student" | "advisor"; fromId: string; body: string; at: string; readAt?: string }
export type DocReviewState = "uploaded" | "in_review" | "verified" | "needs_changes";
export interface DocReview { id: string; studentId: string; name: string; type: string; state: DocReviewState; reason?: string; version: number; updatedAt: string; comments: { by: string; body: string; at: string }[] }
export interface PortalAccessInfo { studentId: string; system: string; sharedAt: string; expiresAt: string; revoked: boolean; history: { at: string; event: string }[] }

// billing
export interface CouponRow { code: string; percentOff: number; maxRedemptions: number | null; redeemed: number; expiresAt: string | null; plans: PlanKey[]; active: boolean }
export interface PaymentRow { id: string; userId: string; userEmail: string; plan: PlanKey; provider: PaymentProviderKey; status: "pending" | "paid" | "failed" | "refunded" | "partially_refunded" | "disputed"; amountMinor: number; currency: string; refundedMinor: number; createdAt: string; providerRef: string }
export interface ProviderSettings {
  key: PaymentProviderKey; enabled: boolean; mode: "test" | "live";
  /** Write-only: only whether a key exists and its last 4 chars are ever readable. */
  keys: { name: string; set: boolean; last4?: string; updatedAt?: string }[];
  webhookUrl: string; webhookSecretSet: boolean; webhookVerifiedAt?: string; lastTestAt?: string; lastTestOk?: boolean;
  currencies: string[]; countries: string[]; methods: string[]; priority: number;
}
export interface RoutingRule { id: string; countries: string[]; currencies: string[]; providers: PaymentProviderKey[] }
export interface PlanConfigRow { key: PlanKey; name: string; monthlyMinor: number; seasonMinor: number; currency: string; documentsPerPeriod: number | null; aiBudgetMicroUsd: number; smsMonthlyCap: number; features: Record<string, boolean>; providerPriceIds: Partial<Record<PaymentProviderKey, string>> }

// comms
export interface EmailTemplate { key: string; name: string; subject: string; body: string; vars: string[]; updatedAt: string; updatedBy: string; channel: "email" | "sms" | "in_app" }
export interface EmailRule { key: string; name: string; enabled: boolean; cadence: string; channels: string[]; templateKey: string; lastRunAt?: string; lastRunSent?: number; lastRunFailed?: number }
export interface QueueItem { id: string; to: string; templateKey: string; channel: "email" | "sms"; status: "queued" | "sent" | "delivered" | "bounced" | "failed"; attempts: number; at: string; error?: string; costMicroUsd?: number }
export interface CommsSettings { dailySendLimit: number; alertThresholdFailurePct: number; quietHoursStart: string; quietHoursEnd: string; supportWhatsApp: string; supportHours: string }

// AI console
export interface AiProviderRow { id: string; key: "anthropic" | "openrouter"; name: string; keyStatus: "set" | "missing" | "env"; /** Last 4 characters of the key in use, never more. */ last4?: string; lastTestAt?: string; lastTestOk?: boolean; lastTestReason?: string }
export interface AiModelRow { id: string; provider: "anthropic" | "openrouter"; providerModelId: string; displayName: string; inPerMTokMicroUsd: number; outPerMTokMicroUsd: number; status: "draft" | "active" | "disabled" | "deprecated"; tools: boolean; structuredOutput: boolean; vision: boolean; tested: Partial<Record<TaskKey, { at: string; passRate: number }>> }
export interface AiRouteRow { id: string; task: TaskKey; version: number; primaryModelId: string; fallbackModelIds: string[]; planOverrides: Partial<Record<PlanKey, string>>; canaryPercent: number; updatedAt: string; updatedBy: string; active: boolean }
export interface AiSettings { globalKillSwitch: boolean; budgetAlertPct: number; monthlyBudgetMicroUsd: number }
export interface AiHealthRow { modelId: string; calls: number; errorRatePct: number; p95Ms: number; breaker: "closed" | "open" | "half_open" }
export interface AiSpendRow { key: string; costMicroUsd: number; calls: number }

// system
export interface FeatureFlag { key: string; description: string; enabled: boolean; rolloutPct: number; updatedAt: string; updatedBy: string }
export interface SiteSettings { siteName: string; maintenanceMode: boolean; supportEmail: string; supportWhatsApp: string; supportHours: string; emailVerificationRequired: boolean; auditRetentionDays: number; softDeleteRetentionDays: number; chatRetentionDays: number; ipAllowList: string[] }
export interface JobRow { id: string; name: string; status: "running" | "ok" | "failed" | "queued"; lastRunAt: string; durationMs: number; error?: string; retries: number }

export interface DashboardMetrics {
  /** "real" = counts over the database; "demo" = generated fixtures (fake mode only). */
  source: "real" | "demo";
  asOf: string;
  funnel: { stage: string; count: number }[];
  mrrMinor: number; currency: string; conversionPct: number;
  aiCost: { perPlan: Record<string, number>; perActiveUserMicroUsd: number; totalMicroUsd: number };
  ingestion: { queueSize: number; staleEditions: number; failures: number };
  reminders: { sent: number; failed: number; sms: { sent: number; failed: number } };
  backlog: { activeAdvisorAssignments: number; stuckDeliveries: number };
  series: { day: string; signups: number; plans: number }[];
}
