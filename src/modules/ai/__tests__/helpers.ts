import { z } from "zod";
import { createTestGateway } from "../testing";

export const labelSchema = z.object({ label: z.string() });

export async function setup(opts: Parameters<typeof createTestGateway>[0] = {}) {
  const t = await createTestGateway(opts);
  t.gateway.registerHandler("classify", {
    promptVersion: "classify@1",
    inputSchema: z.object({ text: z.string() }),
    outputSchema: labelSchema,
    build: (i: { text: string }) => ({ system: "Classify the message.", messages: [{ role: "user" as const, content: i.text }] }),
  });
  t.gateway.registerHandler("chat.light", {
    promptVersion: "chat.light@1",
    build: (i: { text: string }) => ({ messages: [{ role: "user" as const, content: i.text }] }),
  });
  return t;
}
export const OK = '{"label":"deadline_question"}';
