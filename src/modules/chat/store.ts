import type { Conversation, ConversationStore } from "./types";

/** In-memory store (default and tests). TODO(WS-A): Prisma-backed store once chat tables land. */
export function createMemoryStore(newId: () => string = () => `conv_${Math.random().toString(36).slice(2, 10)}`): ConversationStore {
  const convs = new Map<string, Conversation>();
  const mem = new Map<string, string>();
  return {
    async create(ownerKey, at) {
      const c: Conversation = { id: newId(), ownerKey, title: "New chat", createdAt: at, updatedAt: at, messages: [], pending: [], upgradeOffered: false, humanHandoff: false };
      convs.set(c.id, c);
      return structuredClone(c);
    },
    async get(id) { const c = convs.get(id); return c ? structuredClone(c) : null; },
    async save(c) { convs.set(c.id, structuredClone(c)); },
    async list(ownerKey) { return [...convs.values()].filter((c) => c.ownerKey === ownerKey).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((c) => structuredClone(c)); },
    async reassign(from, to) {
      let n = 0;
      for (const c of convs.values()) if (c.ownerKey === from) { c.ownerKey = to; n++; }
      const m = mem.get(from);
      if (m) { mem.set(to, [mem.get(to), m].filter(Boolean).join(" ")); mem.delete(from); }
      return n;
    },
    async deleteOwner(k) { let n = 0; for (const [id, c] of convs) if (c.ownerKey === k) { convs.delete(id); n++; } mem.delete(k); return n; },
    async getMemory(k) { return mem.get(k); },
    async setMemory(k, m) { mem.set(k, m); },
  };
}
