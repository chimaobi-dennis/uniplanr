import { beforeEach, describe, expect, it } from "vitest";
import { resetSingletons } from "../../_shared/singleton";
import { configureChat, configuredChat, getDataParticipant } from "../configure";
import { createPrismaConversationStore, type ChatPrisma } from "../store-prisma";
import { stubAccounts, stubBilling, stubCatalog, stubDocuments, stubGuides, stubKnowledge, stubMatching, stubNotifications } from "../testkit";
import { anon, call, collect, textOf, user } from "./helpers";

/** A tiny in-memory Prisma double for the two delegates chat uses (no live database in tests). */
function fakePrisma(): ChatPrisma & { convs: Map<string, Record<string, unknown>>; msgs: Map<string, Record<string, unknown>> } {
  const convs = new Map<string, Record<string, unknown>>(); const msgs = new Map<string, Record<string, unknown>>();
  let n = 0;
  const match = (r: Record<string, unknown>, w: Record<string, unknown>): boolean => Object.entries(w).every(([k, v]) => {
    if (k === "OR") return (v as Record<string, unknown>[]).some((x) => match(r, x));
    if (k === "NOT") return !match(r, v as Record<string, unknown>);
    return v === null ? r[k] == null : r[k] === v;
  });
  const sortDesc = (rows: Record<string, unknown>[]) => rows.sort((a, b) => +(b.lastMessageAt as Date) - +(a.lastMessageAt as Date));
  return {
    convs, msgs,
    conversation: {
      async create({ data }) { const r = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, userId: null, guestSessionId: null, summary: null, deletedAt: null, createdAt: new Date(), ...data }; convs.set(r.id as string, r); return { ...r }; },
      async findUnique({ where }) { const r = convs.get(where.id as string); return r ? { ...r, messages: [...msgs.values()].filter((m) => m.conversationId === r.id).sort((a, b) => +(a.createdAt as Date) - +(b.createdAt as Date)) } : null; },
      async findFirst({ where }) { return sortDesc([...convs.values()].filter((r) => match(r, where)))[0] ?? null; },
      async findMany({ where = {} }) { return sortDesc([...convs.values()].filter((r) => match(r, where))); },
      async update({ where, data }) { const r = convs.get(where.id as string)!; Object.assign(r, data); return { ...r }; },
      async updateMany({ where, data }) { let c = 0; for (const r of convs.values()) if (match(r, where)) { Object.assign(r, data); c++; } return { count: c }; },
      async deleteMany({ where }) { let c = 0; for (const [id, r] of convs) if (match(r, where)) { convs.delete(id); for (const [mid, m] of msgs) if (m.conversationId === id) msgs.delete(mid); c++; } return { count: c }; },
      async createMany() { return { count: 0 }; },
    },
    message: {
      async create({ data }) { msgs.set(data.id as string, data); return data; },
      async findUnique() { return null; }, async findFirst() { return null; },
      async findMany({ where = {} }) { return [...msgs.values()].filter((m) => match(m, where)); },
      async update() { return {}; }, async updateMany() { return { count: 0 }; }, async deleteMany() { return { count: 0 }; },
      async createMany({ data, skipDuplicates }) { let c = 0; for (const d of data) { if (skipDuplicates && msgs.has(d.id as string)) continue; msgs.set(d.id as string, d); c++; } return { count: c }; },
    },
  };
}

describe("prisma conversation store", () => {
  it("round-trips messages, tool cards, state and memory; claim moves guest chats to the user", async () => {
    const db = fakePrisma();
    const store = createPrismaConversationStore(db);
    const c = await store.create("guest-1", "2026-12-22T09:00:00Z", "guest");
    c.messages.push({ id: "11111111-1111-4111-8111-111111111111", role: "user", text: "hi", at: "2026-12-22T09:00:01Z" });
    c.messages.push({ id: "22222222-2222-4222-8222-222222222222", role: "assistant", text: "hello", at: "2026-12-22T09:00:02Z", tools: [{ tool: "getProfile", result: { ok: true, ui: "profile_panel" } }] });
    c.title = "hi"; c.pending = [{ label: "GPA?", patch: {} }]; c.upgradeOffered = true; c.updatedAt = "2026-12-22T09:00:02Z";
    await store.save(c); await store.save(c); // idempotent: no duplicate messages
    expect(db.msgs.size).toBe(2);
    const got = (await store.get(c.id))!;
    expect(got.messages.map((m) => m.text)).toEqual(["hi", "hello"]);
    expect(got.messages[1].tools?.[0].tool).toBe("getProfile");
    expect(got.upgradeOffered).toBe(true); expect(got.pending[0].label).toBe("GPA?");
    await store.setMemory("guest-1", "bachelor in CS");
    expect(await store.getMemory("guest-1")).toBe("bachelor in CS");
    expect(await store.reassign("guest-1", "user-9")).toBe(1);
    expect((await store.list("user-9")).length).toBe(1);
    expect((await store.list("guest-1")).length).toBe(0);
    expect(await store.deleteOwner("user-9")).toBe(1);
    expect(db.msgs.size).toBe(0);
  });
});

describe("configureChat", () => {
  beforeEach(() => resetSingletons());
  const deps = (db: unknown = null) => ({ db, apis: { accounts: stubAccounts(), billing: stubBilling(), catalog: stubCatalog(), matching: stubMatching(), guides: stubGuides(), knowledge: stubKnowledge(), documents: stubDocuments(), notifications: stubNotifications(), ai: {} } });

  it("wires the real chat on a Prisma store and exposes the GDPR participant", async () => {
    const db = fakePrisma();
    const llm = { async *stream() { yield { type: "text" as const, delta: "Hello!" }; yield { type: "done" as const, tokensIn: 1, tokensOut: 1, costMicroUsd: 0 }; }, async run() { return { abusive: false } as never; } };
    const chat = configureChat(deps(db), { llm });
    expect(configuredChat()).toBe(chat);
    const evs = await collect(chat.handleMessage(anon, { text: "hi" }));
    expect(textOf(evs)).toBe("Hello!");
    expect(db.convs.size).toBe(1);
    const part = getDataParticipant();
    await part.claim("anon_1", "user_9");
    expect((await chat.listConversations({ userId: "user_9", anonymousId: null, roles: [] })).length).toBe(1);
    expect((await part.export("user_9") as unknown[]).length).toBe(1);
    await part.delete("user_9");
    expect(db.convs.size).toBe(0);
  });

  it("with no AI provider configured it says so instead of crashing, and still answers from the knowledge base", async () => {
    const gw = { registerHandler() {}, async run() { throw Object.assign(new Error("none"), { code: "NO_AVAILABLE_MODEL" }); }, async *stream() { throw Object.assign(new Error("none"), { code: "NO_AVAILABLE_MODEL" }); } };
    const d = deps(); (d.apis as { ai: unknown }).ai = gw;
    const chat = configureChat(d);
    const evs = await collect(chat.handleMessage(user, { text: "what is the application fee?" }));
    expect(evs.some((e) => e.type === "notice" && e.kind === "degraded" && /not set up/.test(e.message))).toBe(true);
    expect(textOf(evs)).toMatch(/Application fee/);
    expect(evs.at(-1)?.type).toBe("done");
  });
});
void call;
