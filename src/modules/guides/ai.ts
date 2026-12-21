import { z } from "zod";
import { StepScopeSchema } from "../../contracts/guide";
import { StepTemplateSchema } from "./types";

/**
 * Schemas and prompt builders for the step-builder AI tasks. WS-J registers them with the gateway:
 * ai.registerHandler("steps.generate", { promptVersion, inputSchema, outputSchema, build }).
 * AI output is always a DRAFT for an admin; nothing here publishes.
 */
export const STEPS_PROMPT_VERSION = "steps-v1";

const Quote = z.object({ stepKey: z.string(), quote: z.string(), sourceUrl: z.string().url() });

export const StepsGenerateInput = z.object({
  source: z.object({ url: z.string().url().optional(), text: z.string().min(1) }),
  scope: StepScopeSchema,
  trackKey: z.string(),
  knowledge: z.array(z.object({ id: z.string(), title: z.string(), body: z.string(), sourceUrl: z.string().url().optional() })).default([]),
});
export type StepsGenerateInput = z.infer<typeof StepsGenerateInput>;

export const StepsGenerateOutput = z.object({
  steps: z.array(StepTemplateSchema),
  quotes: z.array(Quote),
  /** Things the source did not state. Never invented. */
  unknowns: z.array(z.object({ stepKey: z.string().optional(), what: z.string() })),
});
export type StepsGenerateOutput = z.infer<typeof StepsGenerateOutput>;

export const StepsImproveInput = z.object({
  template: StepTemplateSchema,
  knowledge: z.array(z.object({ id: z.string(), title: z.string(), body: z.string(), sourceUrl: z.string().url().optional() })).default([]),
});
export const StepsImproveOutput = z.object({
  suggestions: z.array(z.object({ field: z.string(), proposal: z.string(), reason: z.string() })),
  issues: z.array(z.object({ kind: z.enum(["no_source", "unverified_claim", "missing_step", "implies_uniplanr_submits", "bad_due_rule", "other"]), detail: z.string() })),
});

const RULES = [
  "Steps are actions the student does on an official site; the student returns to mark them done.",
  "Never imply Uniplanr submits applications or collects fees for universities.",
  "Every fact needs a source quote and URL from the supplied text or knowledge entries; otherwise list it under unknowns. Never guess fees, dates or limits.",
  "Output must match the schema exactly and every step status must be 'draft'.",
];

export function buildStepsGenerate(input: StepsGenerateInput) {
  return {
    system: ["You draft step templates for a Swedish master's admissions guide.", ...RULES].join("\n"),
    messages: [{ role: "user" as const, content: JSON.stringify({ trackKey: input.trackKey, scope: input.scope, source: input.source, knowledge: input.knowledge }) }],
  };
}
export function buildStepsImprove(input: z.infer<typeof StepsImproveInput>) {
  return {
    system: ["You review one step template: tone, missing steps against the knowledge entries, unsupported claims, due-date rules.", ...RULES].join("\n"),
    messages: [{ role: "user" as const, content: JSON.stringify(input) }],
  };
}
