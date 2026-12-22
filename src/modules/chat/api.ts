import type { Actor, ChatEvent, ChatToolName, ChatToolResult } from "@/contracts";

export type { ChatEvent };
export interface ConversationSummary { id: string; title: string; updatedAt: string }
export interface TranscriptLine { role: "user" | "assistant"; text: string; at: string }
export interface ChatApi {
  /** Streaming turn. Anonymous actors are allowed (no signup wall). */
  handleMessage(actor: Actor, input: { conversationId?: string; text: string }): AsyncIterable<ChatEvent>;
  listConversations(actor: Actor): Promise<ConversationSummary[]>;
  getTranscript(actor: Actor, conversationId: string): Promise<TranscriptLine[]>;
  /** Plain-text/markdown transcript for download and GDPR export. */
  exportTranscript(actor: Actor, conversationId: string): Promise<string>;
  /** Anonymous -> account: move conversations and memory (called by WS-B after claimSession). */
  claimConversations(anonymousId: string, userId: string): Promise<number>;
  /** GDPR export (feeds accounts export) and erasure of a user's chat data. */
  exportUserData(userId: string): Promise<{ id: string; title: string; transcript: string }[]>;
  deleteUserData(userId: string): Promise<number>;
  /** Tool cards of a conversation for rebuilding the side panel on resume. */
  getToolCards(actor: Actor, conversationId: string): Promise<{ tool: ChatToolName; result: ChatToolResult }[]>;
  listTools(): ChatToolName[];
}
