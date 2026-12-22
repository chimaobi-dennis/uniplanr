import type { Actor, ChatToolName, ChatToolResult, Entitlements, ProfilePatch, StudentProfile } from "@/contracts";
import type { AccountsPort, BillingPort, CatalogPort, DocumentsPort, GuidesPort, KnowledgePort, MatchingPort, NotificationsPort } from "./ports";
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
  create(ownerKey: string, at: string, kind?: "user" | "guest"): Promise<Conversation>;
  get(id: string): Promise<Conversation | null>;
  save(c: Conversation): Promise<void>;
  list(ownerKey: string): Promise<Conversation[]>;
  /** Anonymous -> account claim: re-owns every conversation. */
  reassign(fromKey: string, toKey: string): Promise<number>;
  deleteOwner(ownerKey: string): Promise<number>;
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
  accounts: AccountsPort;
  billing: BillingPort;
  catalog: CatalogPort;
  matching: MatchingPort;
  guides: GuidesPort;
  knowledge: KnowledgePort;
  documents: DocumentsPort;
  notifications: NotificationsPort;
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
