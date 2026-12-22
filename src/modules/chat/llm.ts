import { getAi } from "../ai";
import type { LlmEvent, LlmPort } from "./types";

/**
 * Adapter from the ai module's public API to the chat LlmPort. The only place chat touches the gateway.
 * Tolerant of both event shapes seen so far (contract fake: meta; gateway: usage) until WS-N and WS-0 reconcile.
 */
export function createAiLlm(): LlmPort {
  return {
    async *stream(task, input, ctx): AsyncIterable<LlmEvent> {
      const ai = getAi() as unknown as { stream(t: string, i: unknown, c: unknown): AsyncIterable<Record<string, unknown>> };
      try {
        for await (const ev of ai.stream(task, input, ctx)) {
          if (ev.type === "text") yield { type: "text", delta: String(ev.delta ?? "") };
          else if (ev.type === "done") {
            const u = (ev.usage ?? ev.meta ?? {}) as Record<string, number>;
            yield { type: "done", tokensIn: u.inputTokens ?? u.tokensIn ?? 0, tokensOut: u.outputTokens ?? u.tokensOut ?? 0, costMicroUsd: u.costMicroUsd ?? 0 };
          } else if (ev.type === "error") yield { type: "error", code: String(ev.code ?? "ERROR"), retryable: Boolean(ev.retryable) };
        }
      } catch (e) {
        const code = (e as { code?: string }).code ?? "ERROR";
        yield { type: "error", code, retryable: code !== "AI_DISABLED" && code !== "BUDGET_EXCEEDED" };
      }
    },
    async run<T>(task: string, input: unknown, ctx: unknown) {
      const ai = getAi() as unknown as { run(t: string, i: unknown, c: unknown): Promise<{ output: T }> };
      return (await ai.run(task, input, ctx)).output;
    },
  } as LlmPort;
}
