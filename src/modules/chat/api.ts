import type { Actor, ChatEvent, ChatToolName } from "@/contracts";
export type { ChatEvent };
export interface ConversationSummary { id: string; title: string; updatedAt: string }
export interface ChatApi {
  /** Streaming turn. Anonymous actors are allowed (no signup wall). */
  handleMessage(actor: Actor, input: { conversationId?: string; text: string }): AsyncIterable<ChatEvent>;
  listConversations(actor: Actor): Promise<ConversationSummary[]>;
  getTranscript(actor: Actor, conversationId: string): Promise<{ role: "user" | "assistant"; text: string; at: string }[]>;
  listTools(): ChatToolName[];
}
