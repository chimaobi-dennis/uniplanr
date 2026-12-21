import type { Actor } from "@/contracts";
import { AppError } from "@/contracts";
import type { ChatApi, TranscriptLine } from "./api";
import { withConfig, type ChatConfig } from "./config";
import { handleTurn } from "./orchestrator";
import { noopLogger, safeLogger } from "./safety";
import { toolNames } from "./tools";
import type { ChatDeps } from "./types";

export function createChatService(partial: Omit<ChatDeps, "config" | "logger" | "now" | "newId"> & Partial<Pick<ChatDeps, "logger" | "now" | "newId">> & { config?: Partial<ChatConfig> }): ChatApi {
  let n = 0;
  const deps: ChatDeps = {
    ...partial,
    config: withConfig(partial.config),
    logger: safeLogger(partial.logger ?? noopLogger),
    now: partial.now ?? (() => new Date()),
    newId: partial.newId ?? (() => `${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`),
  };
  const key = (a: Actor) => a.userId ?? a.anonymousId;
  const owned = async (a: Actor, id: string) => {
    const c = await deps.store.get(id);
    if (!c || !key(a) || c.ownerKey !== key(a)) throw new AppError("not_found", "Conversation not found");
    return c;
  };
  return {
    handleMessage: (actor, input) => handleTurn(deps, actor, input),
    async listConversations(actor) {
      const k = key(actor);
      return k ? (await deps.store.list(k)).map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt })) : [];
    },
    async getTranscript(actor, id): Promise<TranscriptLine[]> {
      return (await owned(actor, id)).messages.filter((m) => m.text).map((m) => ({ role: m.role, text: m.text, at: m.at }));
    },
    async exportTranscript(actor, id) {
      const c = await owned(actor, id);
      return [`# ${c.title}`, `Exported ${deps.now().toISOString()}`, "", ...c.messages.filter((m) => m.text).map((m) => `**${m.role === "user" ? "You" : "Uniplanr"}** (${m.at})\n${m.text}\n`)].join("\n");
    },
    async claimConversations(anonymousId, userId) { return deps.store.reassign(anonymousId, userId); },
    async exportUserData(userId) {
      const list = await deps.store.list(userId);
      return Promise.all(list.map(async (c) => ({ id: c.id, title: c.title, transcript: await this.exportTranscript({ userId, anonymousId: null, roles: [] }, c.id) })));
    },
    async deleteUserData(userId) { return deps.store.deleteOwner(userId); },
    async getToolCards(actor, id) { return (await owned(actor, id)).messages.flatMap((m) => m.tools ?? []); },
    listTools: () => toolNames,
  };
}
