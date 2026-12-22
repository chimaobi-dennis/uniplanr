// TODO(contracts): reconcile with src/contracts once WS-0 publishes it (Task, Route, ModelRecord, UsageRecord).
import { z } from "zod";

export const PLANS = ["free", "pro", "premium"] as const;
export const planSchema = z.enum(PLANS);
export type Plan = z.infer<typeof planSchema>;

export const providerKindSchema = z.enum(["anthropic", "openrouter", "fake"]);
export type ProviderKind = z.infer<typeof providerKindSchema>;

export const modelStatusSchema = z.enum(["draft", "active", "disabled", "deprecated"]);
export type ModelStatus = z.infer<typeof modelStatusSchema>;

export const capabilitiesSchema = z.object({
  tools: z.boolean(),
  structuredOutput: z.boolean(),
  vision: z.boolean(),
  contextWindow: z.number().int().positive(),
  maxOutput: z.number().int().positive(),
});
export type Capabilities = z.infer<typeof capabilitiesSchema>;

export const providerRecordSchema = z.object({
  id: z.string().min(1),
  kind: providerKindSchema,
  name: z.string(),
  /** Name of the environment variable holding the key. Never the key itself. */
  keyEnvName: z.string().nullable(),
  status: z.enum(["active", "disabled"]),
  /** Provider-side data handling flags passed to the provider where supported. */
  retention: z.object({ zeroRetention: z.boolean(), noTraining: z.boolean() }),
  /** OpenRouter only: vendors the owner approved (e.g. "anthropic"). Empty = none allowed. */
  vendorAllowList: z.array(z.string()).default([]),
});
export type ProviderRecord = z.infer<typeof providerRecordSchema>;

export const modelRecordSchema = z.object({
  id: z.string().min(1),
  providerId: z.string().min(1),
  /** The id as the provider knows it. Data only, never referenced in code. */
  providerModelId: z.string().min(1),
  displayName: z.string(),
  capabilities: capabilitiesSchema,
  /** USD micro-dollars per million tokens (integer), as in contracts. */
  priceInPerMTokMicroUsd: z.number().int().nonnegative(),
  priceOutPerMTokMicroUsd: z.number().int().nonnegative(),
  status: modelStatusSchema,
  lastHealthAt: z.string().nullable().default(null),
});
export type ModelRecord = z.infer<typeof modelRecordSchema>;

export const routeParamsSchema = z.object({
  temperature: z.number().min(0).max(2).optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  timeoutMs: z.number().int().positive().optional(),
});
export type RouteParams = z.infer<typeof routeParamsSchema>;

export const modelChainSchema = z.object({
  primary: z.string(),
  fallbacks: z.array(z.string()).default([]),
});
export type ModelChain = z.infer<typeof modelChainSchema>;

export const routeConfigSchema = modelChainSchema.extend({
  params: routeParamsSchema.default({}),
  planOverrides: z.partialRecord(planSchema, modelChainSchema).default({}),
  canary: z.object({ modelId: z.string(), percent: z.number().min(0).max(100) }).optional(),
});
export type RouteConfig = z.infer<typeof routeConfigSchema>;

export const routeStatusSchema = z.enum(["draft", "testing", "active", "superseded"]);
export type RouteStatus = z.infer<typeof routeStatusSchema>;

export interface RouteVersion {
  taskKey: string;
  version: number;
  status: RouteStatus;
  config: RouteConfig;
  createdAt: string;
  createdBy: string;
  note: string;
  /** Last time this version was made active (rollback goes to the most recently active superseded one). */
  activatedAt?: string;
}

export interface UsageRecord {
  id: string;
  at: string;
  taskKey: string;
  modelId: string | null;
  providerId: string | null;
  userId: string | null;
  plan: Plan | null;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
  latencyMs: number;
  success: boolean;
  /** True when the answering model was not the first one tried. */
  fallbackUsed: boolean;
  attempts: number;
  errorClass: string | null;
  routeVersion: number | null;
  promptVersion: string | null;
}

export interface TestReport {
  modelId: string;
  taskKey: string;
  at: string;
  cases: number;
  passed: number;
  passRate: number;
  costMicroUsd: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  baseline?: { modelId: string; passRate: number; costMicroUsd: number; p50LatencyMs: number; p95LatencyMs: number };
}

export interface GatewaySettings {
  /** "AI off, templates only": every run fails fast with AI_DISABLED. */
  globalKillSwitch: boolean;
  dailyCostCeilingMicroUsd: number | null;
  /** Debug sampling of redacted request/response; off by default and time-boxed. */
  debugSample: { enabled: boolean; expiresAt: string | null; percent: number };
}

export const DEFAULT_SETTINGS: GatewaySettings = {
  globalKillSwitch: false,
  dailyCostCeilingMicroUsd: null,
  debugSample: { enabled: false, expiresAt: null, percent: 0 },
};

export interface RunContext {
  userId?: string | null;
  plan?: Plan;
  conversationId?: string;
  requestId?: string;
  /** Per-run cost cap in micro-USD (ingestion batches). Checked before each call against the running total (the gateway adds each call's cost to spentMicroUsd). */
  runBudget?: { capMicroUsd: number; spentMicroUsd: number };
  signal?: AbortSignal;
}

export interface RunUsage {
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
}

export interface RunResult<T> {
  output: T;
  usage: RunUsage;
  model: { id: string; providerModelId: string; providerId: string };
  promptVersion: string;
  fallbackUsed: boolean;
}
