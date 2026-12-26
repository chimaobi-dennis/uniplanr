import type { z } from "zod";
import { ai } from "@/modules/ai";
import {
  StepsGenerateInput, StepsGenerateOutput, StepsImproveInput, StepsImproveOutput,
  buildStepsGenerate, buildStepsImprove, STEPS_PROMPT_VERSION,
} from "@/modules/guides";
import { MATCH_EXPLAIN_TASK, ExplainFactsSchema, type ExplainFacts } from "@/modules/matching";
import { registerChatAiHandlers } from "@/modules/chat";
import { registerDocumentAiHandlers } from "@/modules/documents";
import { registerIngestionHandlers } from "@/modules/ingestion";

let done = false;

/**
 * Registers every module's AI task handler with the gateway (prompts live with the caller, the gateway owns routing).
 * Idempotent. Chat, document and ingestion handlers are also registered by their own modules when those are first resolved;
 * they are repeated here so a request that never resolves them (the admin model Test) still finds every task's handler.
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
  registerChatAiHandlers(ai as never);
  registerDocumentAiHandlers(ai);
  registerIngestionHandlers((task, handler) => ai.registerHandler(task as never, handler as never));
}
