import type { AiCallContext, AiRunMeta, Task, TaskKey } from "@/contracts";

export interface AiRunResult<T = unknown> { output: T; meta: AiRunMeta }
export type AiStreamEvent =
  | { type: "text"; delta: string }
  | { type: "tool_call"; name: string; input: unknown }
  | { type: "done"; meta: AiRunMeta };

/** The only door to an LLM. Modules pass a task key; the gateway chooses the model (E9). */
export interface AiApi {
  run<T = unknown>(task: TaskKey, input: unknown, ctx: AiCallContext): Promise<AiRunResult<T>>;
  stream(task: TaskKey, input: unknown, ctx: AiCallContext): AsyncIterable<AiStreamEvent>;
  listTasks(): Task[];
}
