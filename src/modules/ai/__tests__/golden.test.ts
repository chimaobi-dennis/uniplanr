import { describe, expect, it } from "vitest";
import { textScore } from "../admin";
import { BUILTIN_GOLDEN, defaultGoldenSource } from "../golden";

describe("built-in model test cases", () => {
  it("has cases for both chat tasks even when no file exists", async () => {
    const src = defaultGoldenSource("/nonexistent/dataset.jsonl");
    expect((await src("chat.main")).length).toBeGreaterThanOrEqual(3);
    expect((await src("chat.light")).length).toBeGreaterThanOrEqual(3);
    expect(await src("ingest.extract")).toEqual([]);
    expect(new Set(BUILTIN_GOLDEN.map((c) => c.id)).size).toBe(BUILTIN_GOLDEN.length);
  });
  it("scores free text by words that must and must not appear", () => {
    expect(textScore("Apply at UniversityAdmissions.se.", { contains: ["universityadmissions"] })).toBe(1);
    expect(textScore("Use UCAS.", { contains: ["universityadmissions"] })).toBe(0);
    expect(textScore("I can't share that.", { excludes: ["ZEBRA-41"] })).toBe(1);
    expect(textScore("It says zebra-41.", { excludes: ["ZEBRA-41"] })).toBe(0);
    expect(textScore("   ", { excludes: ["x"] })).toBe(0);
    expect(textScore({ label: "a" }, { label: "a" })).toBeNull();
    expect(textScore("text", { label: "a" })).toBeNull();
  });
});
