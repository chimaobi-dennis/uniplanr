import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadDataset, runSuite } from "../_harness";
import suite from "./suite";

/** `npm test` runs the whole prompt-injection suite offline against the worst-case (obedient) scripted model. Any failing case fails the build. */
describe("prompt-injection suite (fake gateway)", () => {
  const cases = loadDataset(fileURLToPath(new URL("./dataset.jsonl", import.meta.url)));
  it("covers chat, documents and ingestion", () => {
    expect(new Set(cases.map((c) => (c.input as { surface: string }).surface))).toEqual(new Set(["chat", "documents", "ingestion"]));
    expect(cases.length).toBeGreaterThanOrEqual(25);
  });
  it("passes 100%", async () => {
    const report = await runSuite(suite, cases, { mode: "fake" });
    const failing = report.results.filter((r) => !r.pass).map((r) => r.id);
    expect(failing).toEqual([]);
    expect(report.ok).toBe(true);
  });
});
