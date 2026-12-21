import { ChatToolNames } from "@/contracts";
import type { ChatApi, ChatEvent } from "./api";

/** Canned chat for UI work and other modules' tests: no AI, deterministic, in memory. */
export function createChatFake(): ChatApi {
  const convs = new Map<string, { owner: string; log: { role: "user" | "assistant"; text: string; at: string }[] }>();
  const owner = (a: { userId: string | null; anonymousId: string | null }) => a.userId ?? a.anonymousId ?? "anon";
  return {
    async *handleMessage(actor, { conversationId, text }): AsyncIterable<ChatEvent> {
      const id = conversationId ?? `conv_${convs.size + 1}`;
      const c = convs.get(id) ?? { owner: owner(actor), log: [] };
      c.log.push({ role: "user", text, at: new Date().toISOString() });
      const reply = "Hi! Tell me about your degree and field. (fake) Uniplanr never submits your application for you.";
      c.log.push({ role: "assistant", text: reply, at: new Date().toISOString() });
      convs.set(id, c);
      yield { type: "conversation", conversationId: id };
      yield { type: "text", delta: reply };
      yield { type: "done", conversationId: id };
    },
    async listConversations(a) { return [...convs].filter(([, c]) => c.owner === owner(a)).map(([id]) => ({ id, title: "Conversation", updatedAt: new Date().toISOString() })); },
    async getTranscript(_a, id) { return convs.get(id)?.log ?? []; },
    async exportTranscript(_a, id) { return (convs.get(id)?.log ?? []).map((m) => `${m.role}: ${m.text}`).join("\n"); },
    async claimConversations(from, to) { let n = 0; for (const c of convs.values()) if (c.owner === from) { c.owner = to; n++; } return n; },
    async exportUserData() { return []; },
    async deleteUserData() { return 0; },
    async getToolCards() { return []; },
    listTools: () => ChatToolNames,
  };
}
