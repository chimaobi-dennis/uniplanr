import type { Actor, ProfilePatch } from "@/contracts";
import { createAccountsFake } from "./permissive-accounts";
import { createBillingFake } from "../../billing";
import { createCatalogFake } from "../../catalog";
import { createDocumentsFake } from "../../documents";
import { createGuidesFake } from "../../guides";
import { createKnowledgeFake } from "../../knowledge";
import { createMatchingFake } from "../../matching";
import { createNotificationsFake } from "../../notifications";
import { createChatService } from "../service";
import { createMemoryStore } from "../store";
import type { ChatEvent } from "../api";
import type { LlmEvent, LlmPort } from "../types";

export const user: Actor = { userId: "user_new_1", anonymousId: null, roles: ["student"] };
export const fixtureUser: Actor = { userId: "user_1", anonymousId: null, roles: ["student"] };
export const anon: Actor = { userId: null, anonymousId: "anon_1", roles: [] };

/** Scripted model: each `stream` call pops the next reply; `run` answers by task. */
export function scriptedLlm(replies: string[], run: Record<string, unknown> = {}) {
  const streams: { system: string; messages: { role: string; content: string }[] }[] = [];
  const runs: { task: string; input: unknown }[] = [];
  const llm: LlmPort = {
    async *stream(_t, input): AsyncIterable<LlmEvent> {
      streams.push(input);
      const r = replies.shift() ?? "OK.";
      if (r.startsWith("ERR:")) { yield { type: "error", code: r.slice(4), retryable: !r.includes("BUDGET") }; return; }
      for (const w of r.split(/(?<=\s)/)) yield { type: "text", delta: w };
      yield { type: "done", tokensIn: 10, tokensOut: 10, costMicroUsd: 100 };
    },
    async run(task) { runs.push({ task, input: undefined }); const v = run[task]; if (v instanceof Error) throw v; return (v ?? (task === "classify" ? { abusive: false } : { certain: {}, uncertain: [] })) as never; },
  };
  return { llm, streams, runs };
}

export function build(replies: string[], run: Record<string, unknown> = {}, opts: { plan?: "free" | "pro" | "premium"; signedIn?: boolean } = {}) {
  const s = scriptedLlm(replies, run);
  const billing = createBillingFake(opts.plan ?? "free");
  const accounts = createAccountsFake();
  let i = 0;
  const chat = createChatService({
    llm: s.llm, accounts, billing, catalog: createCatalogFake(), matching: createMatchingFake(), guides: createGuidesFake(),
    knowledge: createKnowledgeFake(), documents: createDocumentsFake(), notifications: createNotificationsFake(), store: createMemoryStore(() => `c${++i}`),
  });
  return { chat, billing, accounts, ...s };
}

export async function collect(it: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> { const out: ChatEvent[] = []; for await (const e of it) out.push(e); return out; }
export const textOf = (evs: ChatEvent[]) => evs.flatMap((e) => (e.type === "text" ? [e.delta] : [])).join("");
export const call = (name: string, input: unknown) => `<tool_call>${JSON.stringify({ name, input })}</tool_call>`;
export const patch = (p: ProfilePatch) => p;
