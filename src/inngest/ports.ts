import type { Deadline, IngestionJob } from "@/contracts";
import type { EventBus } from "@/server/events";

/** Idempotency guard for scheduled work. `claim` returns true only for the first caller of a key. */
export interface RunLog { claim(key: string): Promise<boolean>; }
export function createMemoryRunLog(): RunLog {
  const seen = new Set<string>();
  return { async claim(key) { if (seen.has(key)) return false; seen.add(key); return true; } };
}

export interface DueDeadline { userId: string; ref: { type: string; id: string }; deadline: Deadline }
export interface PortalLink { editionId: string; url: string }
export type LinkHealth = "ok" | "broken";
export interface RollupRow { day: string; costMicroUsd: number; calls: number; failures: number }

/**
 * Everything the background jobs need, as narrow ports. Optional members are capabilities a module may not offer yet:
 * a job whose capability is missing returns `{ skipped: "<why>" }` instead of throwing, so one gap never stops the rest.
 * `buildJobPorts(container)` (src/inngest/ports-from-container.ts) fills these from module public APIs.
 */
export interface JobPorts {
  now(): Date;
  runs: RunLog;
  events: EventBus;
  log(level: "info" | "warn" | "error", msg: string, data?: Record<string, unknown>): void;
  notifications: {
    scheduleForDeadline(userId: string, ref: { type: string; id: string }, deadline: Deadline): Promise<void>;
    /** Sends everything due and processes retries (NotificationService.tick). */
    tick?(now: Date): Promise<unknown>;
  };
  /** Guides: deadlines falling in [from, to). */
  deadlines?: { listBetween(from: Date, to: Date): Promise<DueDeadline[]> };
  ingestion: {
    startIngestion(source: { kind: IngestionJob["kind"]; admissionPeriodId?: string; url?: string; costCapMicroUsd?: number }, actorId: string): Promise<IngestionJob>;
  };
  catalog: {
    listAdmissionPeriods(): Promise<{ id: string; label: string; status: "upcoming" | "open" | "closed"; opensAt?: string; closesAt?: string }[]>;
    listPortalLinks(): Promise<PortalLink[]>;
    recordLinkHealth?(editionId: string, health: LinkHealth, at: Date): Promise<void>;
    listScholarshipEditions(): Promise<{ id: string; cycle: number; reviewStatus: string; deadlineAt?: string }[]>;
    expireScholarshipEdition?(id: string): Promise<void>;
  };
  linkChecker: { check(url: string): Promise<LinkHealth> };
  documents: { purgeDeleted?(olderThan: Date): Promise<number> };
  /** Retention purges (GDPR/NDPR). Each returns how many rows it removed. */
  retention?: {
    purgeAnonymousSessions(olderThan: Date): Promise<{ sessions: number; conversations: number }>;
    purgeConversations(olderThan: Date): Promise<number>;
    purgeAuditLogs(olderThan: Date): Promise<number>;
  };
  billing: {
    dailyUsage?(from: Date, to: Date): Promise<RollupRow[]>;
    saveRollup?(rows: RollupRow[]): Promise<void>;
    /** Compares provider records with orders and applies payments whose webhook was missed. */
    reconcilePayments?(from: Date, to: Date): Promise<{ checked: number; healed: string[]; missingOrders: string[]; mismatches: { orderId: string; reason: string }[]; errors: string[] }>;
  };
  config: JobConfig;
}

export interface JobConfig {
  /** Max micro-USD one ingestion run may spend (passed to startIngestion as costCapMicroUsd). */
  perRunCostCapMicroUsd: number;
  /** Max micro-USD all runs of one scheduled invocation may spend together. */
  perInvocationCostCapMicroUsd: number;
  reminderHorizonDays: number;
  documentRetentionDays: number;
  /** Retention windows from docs/security/checklist.md §6. */
  anonymousSessionRetentionDays: number;
  chatRetentionDays: number;
  auditRetentionDays: number;
  /** Raise an alert when yesterday's AI cost exceeds this (0 = off). */
  dailyAiCostAlertMicroUsd: number;
  linkCheckConcurrency: number;
  linkCheckBatch: number;
}
export const DEFAULT_JOB_CONFIG: JobConfig = {
  perRunCostCapMicroUsd: 2_000_000, perInvocationCostCapMicroUsd: 10_000_000, reminderHorizonDays: 35,
  documentRetentionDays: 30, anonymousSessionRetentionDays: 30, chatRetentionDays: 365, auditRetentionDays: 730, dailyAiCostAlertMicroUsd: 0, linkCheckConcurrency: 5, linkCheckBatch: 200,
};
export function jobConfigFromEnv(env: Record<string, string | undefined>): JobConfig {
  const n = (k: string, d: number) => { const v = Number(env[k]); return Number.isFinite(v) && v >= 0 && env[k] !== undefined && env[k] !== "" ? v : d; };
  return {
    perRunCostCapMicroUsd: n("JOB_INGEST_RUN_COST_CAP_MICRO_USD", DEFAULT_JOB_CONFIG.perRunCostCapMicroUsd),
    perInvocationCostCapMicroUsd: n("JOB_INGEST_INVOCATION_COST_CAP_MICRO_USD", DEFAULT_JOB_CONFIG.perInvocationCostCapMicroUsd),
    reminderHorizonDays: n("JOB_REMINDER_HORIZON_DAYS", DEFAULT_JOB_CONFIG.reminderHorizonDays),
    documentRetentionDays: n("JOB_DOCUMENT_RETENTION_DAYS", DEFAULT_JOB_CONFIG.documentRetentionDays),
    anonymousSessionRetentionDays: n("RETENTION_ANONYMOUS_SESSION_DAYS", DEFAULT_JOB_CONFIG.anonymousSessionRetentionDays),
    chatRetentionDays: n("RETENTION_CHAT_DAYS", DEFAULT_JOB_CONFIG.chatRetentionDays),
    auditRetentionDays: Math.max(730, n("RETENTION_AUDIT_DAYS", DEFAULT_JOB_CONFIG.auditRetentionDays)),
    dailyAiCostAlertMicroUsd: n("JOB_AI_DAILY_COST_ALERT_MICRO_USD", 0),
    linkCheckConcurrency: n("JOB_LINK_CHECK_CONCURRENCY", DEFAULT_JOB_CONFIG.linkCheckConcurrency),
    linkCheckBatch: n("JOB_LINK_CHECK_BATCH", DEFAULT_JOB_CONFIG.linkCheckBatch),
  };
}
