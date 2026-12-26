import { describe, expect, it } from "vitest";
import { registerAiHandlers } from "../ai-handlers";
import { getGateway } from "@/modules/ai";
import { BUILTIN_GOLDEN } from "@/modules/ai/golden";

describe("central AI handler registration", () => {
  it("gives the admin model Test a handler for every task that has built-in cases, and the cases fit its input", () => {
    registerAiHandlers();
    const gw = getGateway();
    for (const task of ["chat.main", "chat.light", "ingest.extract", "steps.generate", "doc.draft"]) expect(gw.handlerFor(task), task).toBeTruthy();
    for (const c of BUILTIN_GOLDEN) {
      const h = gw.handlerFor(String(c.meta?.task)) as { inputSchema?: { safeParse(v: unknown): { success: boolean } } };
      expect(h.inputSchema?.safeParse(c.input).success, c.id).toBe(true);
    }
  });
});
