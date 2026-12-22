import type { ChatToolName, ChatToolResult } from "@/contracts";
import type { Conversation, ConversationStore, StoredMessage } from "./types";

/**
 * Structural slice of the generated Prisma client (schema `uniplanr`, models Conversation and Message).
 * Declared here so chat does not import the generated client (only src/server/db.ts may) and can be tested
 * against a fake delegate. Column mapping: docs in prisma/schema.prisma (`conversation`, `message`).
 */
interface Row { [k: string]: unknown }
interface Delegate {
  create(args: { data: Row }): Promise<Row>;
  findUnique(args: { where: Row; include?: Row }): Promise<Row | null>;
  findFirst(args: { where: Row; orderBy?: Row; select?: Row }): Promise<Row | null>;
  findMany(args: { where?: Row; orderBy?: Row | Row[]; include?: Row; take?: number }): Promise<Row[]>;
  update(args: { where: Row; data: Row }): Promise<Row>;
  updateMany(args: { where: Row; data: Row }): Promise<{ count: number }>;
  deleteMany(args: { where: Row }): Promise<{ count: number }>;
  createMany(args: { data: Row[]; skipDuplicates?: boolean }): Promise<{ count: number }>;
}
export interface ChatPrisma { conversation: Delegate; message: Delegate }

type State = { pending?: Conversation["pending"]; upgradeOffered?: boolean; humanHandoff?: boolean };
const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : typeof d === "string" ? d : new Date().toISOString());
const ownerWhere = (key: string): Row => ({ OR: [{ userId: key }, { guestSessionId: key }] });

function toConversation(r: Row, ownerKey: string): Conversation {
  const st = (r.state ?? {}) as State;
  const msgs = ((r.messages as Row[] | undefined) ?? []).map((m): StoredMessage => {
    const parts = (m.parts ?? {}) as { tools?: { tool: ChatToolName; result: ChatToolResult }[] };
    return { id: String(m.id), role: m.role === "user" ? "user" : "assistant", text: String(m.content ?? ""), at: iso(m.createdAt), tools: parts.tools };
  });
  return {
    id: String(r.id), ownerKey, title: String(r.title ?? "New chat"), createdAt: iso(r.createdAt), updatedAt: iso(r.lastMessageAt ?? r.createdAt),
    messages: msgs, pending: st.pending ?? [], upgradeOffered: !!st.upgradeOffered, humanHandoff: !!st.humanHandoff,
  };
}

/** Conversations, messages and per-user memory on Postgres. Memory = the `summary` of the owner's latest conversation (no extra table). */
export function createPrismaConversationStore(db: ChatPrisma): ConversationStore {
  return {
    async create(ownerKey, at, kind = "user") {
      const r = await db.conversation.create({ data: { ...(kind === "user" ? { userId: ownerKey } : { guestSessionId: ownerKey }), title: "New chat", state: {}, lastMessageAt: new Date(at) } });
      return toConversation({ ...r, messages: [] }, ownerKey);
    },
    async get(id) {
      const r = await db.conversation.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: "asc" } } } });
      if (!r || r.deletedAt) return null;
      return toConversation(r, String(r.userId ?? r.guestSessionId));
    },
    async save(c) {
      await db.conversation.update({ where: { id: c.id }, data: { title: c.title, state: { pending: c.pending, upgradeOffered: c.upgradeOffered, humanHandoff: c.humanHandoff } satisfies State, lastMessageAt: new Date(c.updatedAt) } });
      // Messages are append-only: insert the ones the database does not have yet.
      const have = new Set((await db.message.findMany({ where: { conversationId: c.id } })).map((m) => String(m.id)));
      const fresh = c.messages.filter((m) => !have.has(m.id));
      if (fresh.length) await db.message.createMany({ data: fresh.map((m) => ({ id: m.id, conversationId: c.id, role: m.role, content: m.text, parts: m.tools ? { tools: m.tools } : undefined, createdAt: new Date(m.at) })), skipDuplicates: true });
    },
    async list(ownerKey) {
      const rows = await db.conversation.findMany({ where: { ...ownerWhere(ownerKey), deletedAt: null }, orderBy: { lastMessageAt: "desc" }, take: 100 });
      return rows.map((r) => toConversation(r, ownerKey));
    },
    async reassign(fromKey, toKey) {
      const r = await db.conversation.updateMany({ where: { guestSessionId: fromKey }, data: { userId: toKey, guestSessionId: null } });
      return r.count;
    },
    async deleteOwner(key) { return (await db.conversation.deleteMany({ where: ownerWhere(key) })).count; },
    async getMemory(key) {
      const r = await db.conversation.findFirst({ where: { ...ownerWhere(key), deletedAt: null, NOT: { summary: null } }, orderBy: { lastMessageAt: "desc" } });
      return r?.summary ? String(r.summary) : undefined;
    },
    async setMemory(key, memory) {
      const r = await db.conversation.findFirst({ where: { ...ownerWhere(key), deletedAt: null }, orderBy: { lastMessageAt: "desc" } });
      if (r) await db.conversation.update({ where: { id: r.id }, data: { summary: memory } });
    },
  };
}
