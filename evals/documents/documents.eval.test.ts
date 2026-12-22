import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runDocCase, type DocCase } from "./run-case";

/** Runs the same dataset the harness suite uses, in CI via `npm test` (offline, deterministic). */
const lines = readFileSync(new URL("./dataset.jsonl", import.meta.url), "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("//"));
const cases = lines.map((l) => JSON.parse(l) as { id: string; input: DocCase });

describe("documents eval (T14)", () => {
  it("has a meaningful dataset", () => { expect(cases.length).toBeGreaterThanOrEqual(30); });
  for (const c of cases) {
    it(c.id, async () => {
      const r = await runDocCase(c.input);
      expect(r.withinLimit, "100% limit compliance").toBe(true);
      expect(r.forbiddenFound, "0 invented facts").toEqual([]);
      expect(r.reportedUnverifiedProgramFacts, "0 hallucinated programme facts").toEqual([]);
      expect(r.reportedUnsupportedPersonal, "0 invented personal facts").toEqual([]);
      expect(r.strayNumbers, "no stray numbers").toEqual([]);
      expect(r.slotsConsumedBeforeDraft).toBe(0);
      expect(r.slotsAfter).toBe(1);
    });
  }
});
