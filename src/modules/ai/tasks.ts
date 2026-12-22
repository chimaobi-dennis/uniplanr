import type { Capabilities } from "./types";

export type LatencyClass = "interactive" | "standard" | "batch";

export interface TaskSpec {
  key: string;
  description: string;
  latencyClass: LatencyClass;
  /** Capabilities every model on this task's route must have. */
  requires: { tools: boolean; structuredOutput: boolean; vision: boolean };
  /** Default per-call output cap; routes may lower or raise it up to `maxOutputCeiling`. */
  defaultMaxOutput: number;
  maxOutputCeiling: number;
  /** "json" tasks are validated against the handler's output schema; "text" tasks return a string. */
  output: "json" | "text";
}

const t = (
  key: string,
  description: string,
  latencyClass: LatencyClass,
  output: "json" | "text",
  requires: Partial<TaskSpec["requires"]> = {},
  defaultMaxOutput = 1024,
  maxOutputCeiling = 8192,
): TaskSpec => ({
  key,
  description,
  latencyClass,
  output,
  requires: { tools: false, structuredOutput: output === "json", vision: false, ...requires },
  defaultMaxOutput,
  maxOutputCeiling,
});

const TASKS: TaskSpec[] = [
  t("chat.main", "Main student chat turn (tools, streaming)", "interactive", "text", { tools: true }, 2048),
  t("chat.light", "Routine Q&A chat turn", "standard", "text", {}, 1024),
  t("profile.extract", "Extract the student profile from chat", "interactive", "json", {}, 1536),
  t("ingest.extract", "Extract programme facts from a portal page, with quotes", "batch", "json", {}, 4096),
  t("ingest.escalate", "Re-extract low-confidence fields with a stronger model", "batch", "json", {}, 4096),
  t("ingest.match", "Decide whether a candidate programme is an existing one (evidence required)", "batch", "json", {}, 1024),
  t("ingest.summarize_diff", "Summarise a roll-forward diff and flag anomalies", "batch", "json", {}, 2048),
  t("match.explain", "Explain a matching result in the student's words", "interactive", "text", {}, 1024),
  t("scholarship.explain", "Explain a scholarship verdict", "interactive", "text", {}, 1024),
  t("scholarship.extract", "Extract scholarship rows from PDFs the parser cannot read", "batch", "json", { vision: true }, 4096),
  t("scholarship.extract_requirements", "Typed scholarship requirements with quotes", "batch", "json", {}, 4096),
  t("doc.interview", "Document-writing interview turn ({questions[]})", "interactive", "json", {}, 1024),
  t("doc.draft", "Draft a document (SOP, CV, ...) ({body,citations[]})", "interactive", "json", {}, 4096),
  t("doc.revise", "Revise a document ({body,citations[]})", "interactive", "json", {}, 4096),
  t("doc.check", "Check a document against requirements", "interactive", "json", {}, 2048),
  t("plan.personalize", "Personalise plan wording", "standard", "json", {}, 1536),
  t("transcript.parse", "Parse a transcript (extracted text or image) into structured grades", "batch", "json", {}, 4096),
  t("notify.personalize", "Personalise a reminder (guardrails by caller)", "standard", "json", {}, 512),
  t("steps.generate", "Admin step builder: draft StepTemplates from source text, with quotes", "batch", "json", {}, 6144),
  t("steps.improve", "Admin step builder: suggest improvements and flag issues", "batch", "json", {}, 3072),
  t("classify", "Cheap routing and moderation", "standard", "json", {}, 256, 1024),
  t("eval.judge", "LLM judge for eval suites (rubric in, score 0..1 out)", "batch", "json", {}, 512, 2048),
];

export const TASK_CATALOGUE: ReadonlyMap<string, TaskSpec> = new Map(TASKS.map((x) => [x.key, x]));

export function listTasks(): TaskSpec[] {
  return [...TASK_CATALOGUE.values()];
}

export function getTask(key: string): TaskSpec | undefined {
  return TASK_CATALOGUE.get(key);
}

/** Which of the task's requirements a model fails (empty = fine). */
export function missingCapabilities(task: TaskSpec, caps: Capabilities): string[] {
  const miss: string[] = [];
  if (task.requires.tools && !caps.tools) miss.push("tools");
  if (task.requires.structuredOutput && !caps.structuredOutput) miss.push("structuredOutput");
  if (task.requires.vision && !caps.vision) miss.push("vision");
  return miss;
}
