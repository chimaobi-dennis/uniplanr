import { globalSingleton } from "../_shared/singleton";
import type { ChatApi } from "./api";
import { createGatewayLlm, registerChatAiHandlers, type GatewayLike } from "./ai";
import type { ChatConfig } from "./config";
import type { AccountsPort, BillingPort, CatalogPort, DocumentsPort, GuidesPort, KnowledgePort, MatchingPort, NotificationsPort } from "./ports";
import { createChatService } from "./service";
import { createMemoryStore } from "./store";
import { createPrismaConversationStore, type ChatPrisma } from "./store-prisma";
import type { LlmPort } from "./types";

/** Subset of the composition root's ModuleDeps that chat uses (structural; see src/server/ports.ts). */
export interface ChatModuleDeps {
  db: unknown | null;
  apis: { accounts: AccountsPort; billing: BillingPort; catalog: CatalogPort; matching: MatchingPort; guides: GuidesPort; knowledge: KnowledgePort; documents: DocumentsPort; notifications: NotificationsPort; ai: unknown };
  now?: () => Date;
}
export interface ChatOverrides { llm?: LlmPort; config?: Partial<ChatConfig> }

const SLOT = "chat.service";
const PARTICIPANT = "chat.participant";

/**
 * Composition-root entry (called once by src/server/container.ts, before any request): builds the real chat on the
 * resolved module APIs, the Prisma store when a database is present (memory otherwise), and registers the AI handlers.
 */
export function configureChat(deps: ChatModuleDeps, overrides: ChatOverrides = {}): ChatApi {
  const gw = deps.apis.ai as GatewayLike;
  if (!overrides.llm && typeof gw?.registerHandler === "function") registerChatAiHandlers(gw);
  const store = deps.db ? createPrismaConversationStore(deps.db as ChatPrisma) : globalSingleton("chat.store", () => createMemoryStore());
  const { ai: _ai, ...ports } = deps.apis; void _ai;
  const chat = createChatService({ ...ports, llm: overrides.llm ?? createGatewayLlm(gw), store, now: deps.now, config: overrides.config });
  globalSingleton(SLOT, () => ({ chat })).chat = chat;
  globalSingleton(PARTICIPANT, () => ({ chat })).chat = chat;
  return chat;
}

/** The configured chat, or null before `configureChat` ran. */
export function configuredChat(): ChatApi | null { return globalSingleton<{ chat?: ChatApi }>(SLOT, () => ({})).chat ?? null; }

/** GDPR/guest participant for accounts (WS-B DataParticipant): the container registers it via `registerParticipant`. */
export function getDataParticipant() {
  const c = () => { const x = configuredChat(); if (!x) throw new Error("chat is not configured"); return x; };
  return {
    name: "chat",
    claim: async (anonymousId: string, userId: string) => { await c().claimConversations(anonymousId, userId); },
    export: (userId: string) => c().exportUserData(userId),
    delete: async (userId: string) => { await c().deleteUserData(userId); },
  };
}
