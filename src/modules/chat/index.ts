import { selectModule } from "../_shared/select";
import { createChatFake } from "./fake";
import { createChatReal } from "./real";
export type { ChatApi, ChatEvent, ConversationSummary, TranscriptLine } from "./api";
export type { ChatConfig } from "./config";
export type { ConversationStore, LlmPort, LlmEvent } from "./types";
export { createChatFake } from "./fake";
export { createChatService } from "./service";
export { createMemoryStore } from "./store";
export { DEFAULT_CHAT_CONFIG } from "./config";

export const getChat = selectModule("chat", { fake: () => createChatFake(), real: createChatReal });
export { currentActor } from "./actor";
export { createRateLimiter } from "./ratelimit";
