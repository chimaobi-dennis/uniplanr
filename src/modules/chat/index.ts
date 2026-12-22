import { selectModule } from "../_shared/select";
import { createChatFake } from "./fake";
import { createChatReal } from "./real";
export type { ChatApi, ConversationSummary, TranscriptLine } from "./api";
export type { ChatConfig } from "./config";
export type { ConversationStore, LlmPort, LlmEvent } from "./types";
export { createChatFake } from "./fake";
export { createChatService } from "./service";
export { createMemoryStore } from "./store";
export { DEFAULT_CHAT_CONFIG } from "./config";

export const getChat = selectModule("chat", { fake: () => createChatFake(), real: createChatReal });
export { configureChat, getDataParticipant, configuredChat } from "./configure";
export type { ChatModuleDeps } from "./configure";
export { createPrismaConversationStore } from "./store-prisma";
export type { ChatPrisma } from "./store-prisma";
export { registerChatAiHandlers, createGatewayLlm, AI_NOT_CONFIGURED } from "./ai";
export type { ChatEvent } from "./api";
export { createRateLimiter } from "./ratelimit";
