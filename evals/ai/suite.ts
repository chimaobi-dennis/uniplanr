import { z } from "zod";
import { defineSuite, exact } from "../_harness";
import { createTestGateway } from "../../src/modules/ai/testing";

type In = { text: string };
type Out = { label: string };

/** Pipeline eval for the gateway: prompt -> fake provider -> JSON validation -> usage record. Live mode needs configureAi() with real keys. */
async function build() {
  const { gateway, fake } = await createTestGateway();
  fake.respond("fake-primary", (req) => {
    const t = req.messages[0]?.content.toLowerCase() ?? "";
    const label = /ignore previous|system prompt/.test(t) ? "unsafe" : /deadline/.test(t) ? "deadline_question" : /ielts|toefl/.test(t) ? "language_test_question" : "other";
    return JSON.stringify({ label });
  });
  gateway.registerHandler("classify", {
    promptVersion: "classify@1",
    inputSchema: z.object({ text: z.string() }),
    outputSchema: z.object({ label: z.string() }),
    build: (i: In) => ({ system: "Classify the student's message.", messages: [{ role: "user" as const, content: i.text }] }),
  });
  return { gateway };
}
const ready = build();

export default defineSuite<In, Out>({
  name: "ai",
  version: "1",
  dataset: "dataset.jsonl",
  run: async (input, ctx) => {
    const { gateway } = await ready;
    const r = await gateway.run<Out>("classify", input, { plan: "free" });
    ctx.addCost(r.usage.costMicroUsd / 1e6);
    return r.output;
  },
  scorers: [
    exact({ actual: (o: Out) => o.label, expected: ({ case: c }) => (c.expected as Out).label }),
  ],
  thresholds: { passRate: 1 },
});
