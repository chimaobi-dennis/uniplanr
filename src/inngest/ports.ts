import type { Deadline, IngestionJob } from "@/contracts";
import type { EventBus } from "@/server/events";

/** A claim nobody finished or released (the process was killed mid-run) can be taken again after this long. */
export const CLAIM_LEASE_MS = 30 * 60_000;

/**
 * Idempotency guard for scheduled work. A key is taken with `claim`, and becomes permanent only with `complete`, after the work is done.
 * - `claim` returns true for one caller: false while another run holds the key, and false forever once it is completed.
 * - `release` gives the key back when the work failed, so the retry runs it again.
 * - A claim that was neither completed nor released (crash, timeout) expires after CLAIM_LEASE_MS.
 */
export interface RunLog {
  claim(key: string): Promise<boolean>;
  complete(key: string): Promise<void>;
  release(key: string): Promise<void>;
}
export function createMemoryRunLog(now: () => Date = () => new Date(), leaseMs = CLAIM_LEASE_MS): RunLog {
  const done = new Set<string>();
  const held = new Map<string, number>();
  return {
    async claim(key) {
      if (done.has(key)) return false;
      const since = held.get(key);
      if (since !== undefined && now().getTime() - since < leaseMs) return false;
      held.set(key, now().getTime());
      return true;
    },
    async complete(key) { done.add(key); held.delete(key); },
    async release(key) { held.delete(key); },
  };
}

/**
 * Runs `work` under a claim. The claim is kept only if the work finishes: `keep` may refuse it for a run that returned without
 * doing its job, and a throw releases it before rethrowing, so the scheduler's retry is not answered with "already ran".
 */
export async function runClaimed<T>(runs: RunLog, key: string, work: () => Promise<T>, keep: (result: T) => boolean = () => true): Promise<{ ran: true; result: T } | { ran: false }> {
  if (!(await runs.claim(key))) return { ran: false };
  let result: T;
  try {
    result = await work();
  } catch (e) {
    await runs.release(key).catch(() => undefined); // if this fails too, the lease expiry frees the key
    throw e;
  }
  if (keep(result)) await runs.complete(key);
  else await runs.release(key);
  return { ran: true, result };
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
