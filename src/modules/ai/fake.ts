import type { AiApi } from "./api";
import { fixtureTasks } from "./fixtures";
import { now } from "../_shared/select";

const meta = { modelId: "fake-model", provider: "anthropic" as const, tokensIn: 10, tokensOut: 10, costMicroUsd: 0, latencyMs: 1, fallbackUsed: false, promptVersion: "fake-1" };

/** Deterministic fake: echoes the task key. Tests can pass `scripted` outputs per task. */
export function createAiFake(scripted: Record<string, unknown> = {}): AiApi & { calls: { task: string; input: unknown }[] } {
  const calls: { task: string; input: unknown }[] = [];
  void now;
  return {
    calls,
    async run(task, input) {
      calls.push({ task, input });
      return { output: (scripted[task] ?? { echo: task }) as never, meta };
    },
    async *stream(task, input) {
      calls.push({ task, input });
      const text = typeof scripted[task] === "string" ? (scripted[task] as string) : `[fake ${task}]`;
      yield { type: "text", delta: text };
      yield { type: "done", meta };
    },
    listTasks: () => fixtureTasks,
  };
}
