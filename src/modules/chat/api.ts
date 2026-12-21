import type { Actor, ChatToolName, ChatToolResult } from "@/contracts";
export type ChatEvent =
  | { type: "text"; delta: string }
  | { type: "tool_result"; tool: ChatToolName; result: ChatToolResult }
  | { type: "done"; conversationId: string };
export interface ConversationSummary { id: string; title: string; updatedAt: string }
export interface ChatApi {
  /** Streaming turn. Anonymous actors are allowed (no signup wall). */
  handleMessage(actor: Actor, input: { conversationId?: string; text: string }): AsyncIterable<ChatEvent>;
  listConversations(actor: Actor): Promise<ConversationSummary[]>;
  getTranscript(actor: Actor, conversationId: string): Promise<{ role: "user" | "assistant"; text: string; at: string }[]>;
  listTools(): ChatToolName[];
}
