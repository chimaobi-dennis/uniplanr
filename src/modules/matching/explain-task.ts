import { z } from "zod";
import type { ExplainFacts } from "./types";

/**
 * Definition of the `match.explain` AI task, for the composition layer to register with
 * `ai.registerHandler("match.explain", MATCH_EXPLAIN_TASK)` and wrap as an ExplainFn
 * (`facts => ai.run("match.explain", facts, {userId, plan}).then(r => r.output)`), catching GatewayError
 * (AI_DISABLED | BUDGET_EXCEEDED | ALL_MODELS_FAILED) so matching falls back to the deterministic text.
 * Matching itself never imports the gateway.
 */
export const ExplainFactsSchema = z.object({
  profileFingerprint: z.string(), editionId: z.string(), programName: z.string(),
  verdict: z.enum(["eligible", "likely", "unclear", "not_eligible"]),
  met: z.array(z.string()),
  unmet: z.array(z.object({ key: z.string(), reason: z.string(), remediable: z.boolean() })),
  unverified: z.array(z.object({ key: z.string(), reason: z.string() })),
  fitReasons: z.array(z.string()),
});

export const MATCH_EXPLAIN_TASK = {
  promptVersion: "match.explain@1",
  inputSchema: ExplainFactsSchema,
  /** Text output, at most ~120 words; verified by guardExplanation() afterwards. */
  build: (facts: ExplainFacts): { system: string; user: string } => ({
    system: [
      "You explain a programme-eligibility result to a student applying for a Swedish master's programme.",
      "The verdict and the criteria below were computed by deterministic rules. You may only rephrase them.",
      "Never change, soften or upgrade the verdict. Never say the student is eligible unless the verdict is 'eligible'.",
      "Never promise admission. Never invent requirements, scores or deadlines. Mention that Uniplanr does not submit applications only if asked.",
      "Be plain, kind and concrete: at most 120 words.",
    ].join("\n"),
    user: JSON.stringify(facts),
  }),
} as const;
