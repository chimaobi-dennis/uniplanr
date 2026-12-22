import { z } from "zod";
import { IdSchema, InstantSchema } from "./common";
import { PlanKeySchema } from "./billing";

/**
 * Task keys (REBUILD_PLAN §3.1). Modules call `ai.run(taskKey, input, ctx)`; they never name a model or provider.
 * New tasks: send WS-N a NEED / RFC.
 */
export const TaskKeys = [
  "chat.main", "chat.light", "profile.extract", "ingest.extract", "ingest.escalate", "ingest.match", "ingest.summarize_diff",
  "match.explain", "scholarship.explain", "scholarship.extract", "scholarship.extract_requirements",
  "doc.interview", "doc.draft", "doc.revise", "doc.check", "plan.personalize", "transcript.parse",
  "notify.personalize", "classify", "embed", "steps.generate", "steps.improve", "eval.judge",
] as const;
export const TaskKeySchema = z.enum(TaskKeys);
export type TaskKey = z.infer<typeof TaskKeySchema>;

export const LatencyClassSchema = z.enum(["interactive", "standard", "batch"]);

/** A named job defined in code with capability requirements. */
export const TaskSchema = z.object({
  key: TaskKeySchema,
  description: z.string(),
  requires: z.object({
    tools: z.boolean().default(false),
    structuredOutput: z.boolean().default(false),
    vision: z.boolean().default(false),
    streaming: z.boolean().default(false),
  }),
  latencyClass: LatencyClassSchema,
  maxOutputTokens: z.number().int().positive(),
  promptVersion: z.string(),
});
export type Task = z.infer<typeof TaskSchema>;

export const ProviderKeySchema = z.enum(["anthropic", "openrouter"]);
export type ProviderKey = z.infer<typeof ProviderKeySchema>;

/** A usable model. Provider model ids are DATA (seed/admin), never hard-coded in app code. */
export const ModelRecordSchema = z.object({
  id: IdSchema,
  provider: ProviderKeySchema,
  providerModelId: z.string(),
  displayName: z.string(),
  capabilities: z.object({
    tools: z.boolean(), structuredOutput: z.boolean(), vision: z.boolean(),
    contextWindow: z.number().int().positive(), maxOutput: z.number().int().positive(),
  }),
  /** USD micro-dollars per million tokens, integers. */
  priceInPerMTokMicroUsd: z.number().int().nonnegative(),
  priceOutPerMTokMicroUsd: z.number().int().nonnegative(),
  status: z.enum(["draft", "active", "disabled", "deprecated"]),
  lastHealthCheckAt: InstantSchema.optional(),
});
export type ModelRecord = z.infer<typeof ModelRecordSchema>;

export const RouteSchema = z.object({
  id: IdSchema,
  task: TaskKeySchema,
  version: z.number().int().positive(),
  primaryModelId: IdSchema,
  /** Ordered fallbacks; each must satisfy the task's capability requirements. */
  fallbackModelIds: z.array(IdSchema).default([]),
  params: z.object({
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().int().positive().optional(),
    timeoutMs: z.number().int().positive().optional(),
  }).default({}),
  planOverrides: z.partialRecord(PlanKeySchema, z.object({ primaryModelId: IdSchema, fallbackModelIds: z.array(IdSchema).default([]) })).default({}),
  canary: z.object({ modelId: IdSchema, percent: z.number().min(0).max(100) }).optional(),
  updatedBy: IdSchema.optional(),
  updatedAt: InstantSchema,
});
export type Route = z.infer<typeof RouteSchema>;

/** Call context passed to `ai.run`: lets the gateway check budget and meter usage. */
export const AiCallContextSchema = z.object({
  userId: IdSchema.nullable(),
  plan: PlanKeySchema,
  conversationId: IdSchema.optional(),
});
export type AiCallContext = z.infer<typeof AiCallContextSchema>;

export const AiRunMetaSchema = z.object({
  modelId: IdSchema,
  provider: ProviderKeySchema,
  tokensIn: z.number().int(),
  tokensOut: z.number().int(),
  costMicroUsd: z.number().int(),
  latencyMs: z.number().int(),
  fallbackUsed: z.boolean(),
  promptVersion: z.string(),
});
export type AiRunMeta = z.infer<typeof AiRunMetaSchema>;

/** The gateway's own usage log (superset of billing UsageRecord fields). */
export { UsageRecordSchema, type UsageRecord } from "./billing";
