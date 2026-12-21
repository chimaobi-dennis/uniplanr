import { ChatToolNames } from "@/contracts";
import type { ChatApi, ChatEvent } from "./api";

export function createChatFake(): ChatApi {
  const convs = new Map<string, { role: "user" | "assistant"; text: string; at: string }[]>();
  return {
    async *handleMessage(_actor, { conversationId, text }): AsyncIterable<ChatEvent> {
      const id = conversationId ?? `conv_${convs.size + 1}`;
      const log = convs.get(id) ?? [];
      log.push({ role: "user", text, at: new Date().toISOString() });
      const reply = "Hi! Tell me about your degree and field. (fake) Uniplanr never submits your application for you.";
      log.push({ role: "assistant", text: reply, at: new Date().toISOString() });
      convs.set(id, log);
      yield { type: "text", delta: reply };
      yield { type: "done", conversationId: id };
    },
    async listConversations() { return [...convs.keys()].map((id) => ({ id, title: "Conversation", updatedAt: new Date().toISOString() })); },
    async getTranscript(_a, id) { return convs.get(id) ?? []; },
    listTools: () => ChatToolNames,
  };
}
