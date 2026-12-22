import { z } from "zod";
import { IdSchema } from "./common";
import { ProfilePatchSchema } from "./profile";
import { MatchFiltersSchema } from "./match";
import { ProgramSearchFiltersSchema } from "./program";
import { DocumentTypeKeySchema, DocumentTargetSchema } from "./document-context";
import { UpgradeHintSchema } from "./errors";

/** Tool input schemas (REBUILD_PLAN §3). Every tool receives the caller's Entitlements and returns an upgrade hint instead of data when not entitled. */
export const ChatToolInputs = {
  updateProfile: z.object({ patch: ProfilePatchSchema }),
  getProfile: z.object({}),
  searchPrograms: z.object({ filters: ProgramSearchFiltersSchema }),
  matchPrograms: z.object({ filters: MatchFiltersSchema.partial().optional() }),
  getProgram: z.object({ editionId: IdSchema }),
  comparePrograms: z.object({ editionIds: z.array(IdSchema).min(2).max(4) }),
  createGuide: z.object({ editionIds: z.array(IdSchema).min(1), scholarshipEditionIds: z.array(IdSchema).optional() }),
  getGuide: z.object({}),
  completeStep: z.object({ stepId: IdSchema, answers: z.record(z.string(), z.unknown()).optional() }),
  explainStep: z.object({ stepId: IdSchema }),
  getDeadlines: z.object({ withinDays: z.number().int().positive().optional() }),
  searchKnowledge: z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(10).default(5) }),
  findScholarships: z.object({ editionId: IdSchema.optional() }),
  requestHumanAdvisor: z.object({ reason: z.string().optional() }),
  startDocument: z.object({ target: DocumentTargetSchema, docType: DocumentTypeKeySchema }),
  draftDocument: z.object({ projectId: IdSchema, instruction: z.string().optional() }),
} as const;
export type ChatToolName = keyof typeof ChatToolInputs;
export type ChatToolInput<N extends ChatToolName> = z.infer<(typeof ChatToolInputs)[N]>;
export const ChatToolNames = Object.keys(ChatToolInputs) as ChatToolName[];

/** Uniform tool result: data, or an upgrade hint, never both. */
export const ChatToolResultSchema = z.object({
  ok: z.boolean(),
  data: z.unknown().optional(),
  upgrade: UpgradeHintSchema.optional(),
  /** Rich UI the chat should render for this result. */
  ui: z.enum(["match_cards", "step_card", "deadline_timeline", "profile_panel", "document_editor", "none"]).default("none"),
});
export type ChatToolResult = z.infer<typeof ChatToolResultSchema>;

/** Streaming events from a chat turn (server -> client). */
export const ChatEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("conversation"), conversationId: IdSchema }),
  z.object({ type: z.literal("text"), delta: z.string() }),
  z.object({ type: z.literal("tool_result"), tool: z.enum(ChatToolNames as [ChatToolName, ...ChatToolName[]]), result: ChatToolResultSchema }),
  z.object({ type: z.literal("notice"), kind: z.enum(["upgrade", "degraded", "handoff", "refusal", "confirm"]), message: z.string() }),
  z.object({ type: z.literal("error"), code: z.string(), retryable: z.boolean(), message: z.string() }),
  z.object({ type: z.literal("done"), conversationId: IdSchema }),
]);
export type ChatEvent = z.infer<typeof ChatEventSchema>;
