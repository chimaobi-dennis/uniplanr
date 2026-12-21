import type { Actor, ChatToolName, ChatToolResult, Entitlements, ProfilePatch, StudentProfile } from "@/contracts";
import type { AccountsApi } from "../accounts/api";
import type { BillingApi } from "../billing/api";
import type { CatalogApi } from "../catalog/api";
import type { DocumentsApi } from "../documents/api";
import type { GuidesApi } from "../guides/api";
import type { KnowledgeApi } from "../knowledge/api";
import type { MatchingApi } from "../matching/api";
import type { NotificationsApi } from "../notifications/api";
import type { ChatConfig } from "./config";
import type { Logger } from "./safety";

export type Role = "user" | "assistant";
export interface StoredMessage {
  id: string;
  role: Role;
  text: string;
  at: string;
  /** Tool cards attached to an assistant message (for replay and the side panel). */
  tools?: { tool: ChatToolName; result: ChatToolResult }[];
}
export interface Conversation {
  id: string;
  ownerKey: string; // userId or anonymousId
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: StoredMessage[];
  /** Uncertain extracted values waiting for the student's confirmation. */
  pending: { label: string; patch: ProfilePatch }[];
  upgradeOffered: boolean;
  humanHandoff: boolean;
}

export interface ConversationStore {
  create(ownerKey: string, at: string): Promise<Conversation>;
  get(id: string): Promise<Conversation | null>;
  save(c: Conversation): Promise<void>;
  list(ownerKey: string): Promise<Conversation[]>;
  /** Anonymous -> account claim: re-owns every conversation. */
  reassign(fromKey: string, toKey: string): Promise<number>;
  getMemory(ownerKey: string): Promise<string | undefined>;
  setMemory(ownerKey: string, memory: string): Promise<void>;
}

/** One model-facing step. Provider details live in the ai module. */
export type LlmEvent =
  | { type: "text"; delta: string }
  | { type: "done"; tokensIn: number; tokensOut: number; costMicroUsd: number }
  | { type: "error"; code: string; retryable: boolean };
export interface LlmCtx { userId: string | null; plan: Entitlements["plan"]; conversationId?: string }
export interface LlmPort {
  stream(task: "chat.main" | "chat.light", input: { system: string; messages: { role: Role; content: string }[] }, ctx: LlmCtx): AsyncIterable<LlmEvent>;
  run<T>(task: "classify" | "profile.extract" | "chat.light", input: unknown, ctx: LlmCtx): Promise<T>;
}

export interface ChatDeps {
  llm: LlmPort;
  accounts: AccountsApi;
  billing: BillingApi;
  catalog: CatalogApi;
  matching: MatchingApi;
  guides: GuidesApi;
  knowledge: KnowledgeApi;
  documents: DocumentsApi;
  notifications: NotificationsApi;
  store: ConversationStore;
  config: ChatConfig;
  logger: Logger;
  now: () => Date;
  newId: () => string;
}

export interface ToolContext {
  actor: Actor;
  entitlements: Entitlements;
  conversationId: string;
  deps: ChatDeps;
  profile: () => Promise<StudentProfile | null>;
}
