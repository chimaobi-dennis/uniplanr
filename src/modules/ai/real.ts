import type { AiApi, AiStreamEvent } from "./api";
import type { AiRunMeta, Task, TaskKey } from "@/contracts";
import { GatewayError } from "./errors";
import type { Gateway } from "./gateway";
import { listTasks } from "./tasks";
import { getGateway, whenReady } from "./state";

const providerKey = (id: string): AiRunMeta["provider"] => (id === "openrouter" ? "openrouter" : "anthropic");

/** The contract `AiApi` (src/contracts) over the gateway. Modules that need handlers/usage details use the native `ai` facade. */
export function createAiReal(gateway: () => Gateway = getGateway): AiApi {
  return {
    async run(task, input, ctx) {
      await whenReady();
      const t0 = Date.now();
      const r = await gateway().run(task, input, { userId: ctx.userId, plan: ctx.plan, conversationId: ctx.conversationId });
      return {
        output: r.output as never,
        meta: { modelId: r.model.id, provider: providerKey(r.model.providerId), tokensIn: r.usage.inputTokens, tokensOut: r.usage.outputTokens, costMicroUsd: r.usage.costMicroUsd, latencyMs: Date.now() - t0, fallbackUsed: r.fallbackUsed, promptVersion: r.promptVersion },
      };
    },
    async *stream(task: TaskKey, input, ctx): AsyncIterable<AiStreamEvent> {
      await whenReady();
      const t0 = Date.now();
      for await (const ev of gateway().stream(task, input, { userId: ctx.userId, plan: ctx.plan, conversationId: ctx.conversationId })) {
        if (ev.type === "text") yield ev;
        else if (ev.type === "done") yield { type: "done", meta: { modelId: ev.model.id, provider: providerKey(ev.model.providerId), tokensIn: ev.usage.inputTokens, tokensOut: ev.usage.outputTokens, costMicroUsd: ev.usage.costMicroUsd, latencyMs: Date.now() - t0, fallbackUsed: ev.fallbackUsed, promptVersion: ev.promptVersion } };
        else throw new GatewayError(ev.code === "STREAM_INTERRUPTED" ? "STREAM_INTERRUPTED" : ev.code, ev.message);
      }
    },
    listTasks(): Task[] {
      return listTasks().map((t) => ({
        key: t.key as TaskKey, description: t.description,
        requires: { tools: t.requires.tools, structuredOutput: t.requires.structuredOutput, vision: t.requires.vision, streaming: t.output === "text" },
        latencyClass: t.latencyClass, maxOutputTokens: t.defaultMaxOutput, promptVersion: getGateway().handlerFor(t.key)?.promptVersion ?? "unregistered",
      }));
    },
  };
}
