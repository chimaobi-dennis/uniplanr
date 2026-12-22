import type { z } from "zod";
import { ai } from "@/modules/ai";
import {
  StepsGenerateInput, StepsGenerateOutput, StepsImproveInput, StepsImproveOutput,
  buildStepsGenerate, buildStepsImprove, STEPS_PROMPT_VERSION,
} from "@/modules/guides";
import { MATCH_EXPLAIN_TASK, ExplainFactsSchema, type ExplainFacts } from "@/modules/matching";

let done = false;

/**
 * Registers every module's AI task handler with the gateway (prompts live with the caller, the gateway owns routing).
 * Idempotent. Document handlers are registered by the documents module itself when it is first resolved.
 */
export function registerAiHandlers(): void {
  if (done) return;
  done = true;
  ai.registerHandler("steps.generate", { promptVersion: STEPS_PROMPT_VERSION, inputSchema: StepsGenerateInput, outputSchema: StepsGenerateOutput, build: buildStepsGenerate });
  ai.registerHandler("steps.improve", { promptVersion: STEPS_PROMPT_VERSION, inputSchema: StepsImproveInput, outputSchema: StepsImproveOutput, build: buildStepsImprove });
  ai.registerHandler("match.explain", {
    promptVersion: MATCH_EXPLAIN_TASK.promptVersion,
    inputSchema: ExplainFactsSchema as unknown as z.ZodType<ExplainFacts>,
    build: (facts: ExplainFacts) => { const b = MATCH_EXPLAIN_TASK.build(facts); return { system: b.system, messages: [{ role: "user" as const, content: b.user }] }; },
  });
}
