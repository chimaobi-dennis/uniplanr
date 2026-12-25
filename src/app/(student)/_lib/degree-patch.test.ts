import { describe, expect, it } from "vitest";
import type { ProfilePatch } from "@/contracts";
import { mergeDegreePatch } from "./forms";

const patch = (p: unknown) => p as ProfilePatch;

describe("mergeDegreePatch", () => {
  it("merges a country answer into the degree already on file", () => {
    const out = mergeDegreePatch(patch({ academic: { highestDegree: { country: "NG" } } }), { academic: { highestDegree: { level: "bachelor", field: "Physics" } } });
    expect(out).toEqual({ academic: { highestDegree: { level: "bachelor", field: "Physics", country: "NG" } } });
  });
  it("leaves the degree out when there is none on file and the answer has no level", () => {
    expect(mergeDegreePatch(patch({ academic: { highestDegree: { country: "NG" } } }), null)).toEqual({});
    expect(mergeDegreePatch(patch({ personal: { nationality: "NG" }, academic: { highestDegree: { country: "NG" } } }), { academic: {} })).toEqual({ personal: { nationality: "NG" } });
  });
  it("does not touch a patch without a degree", () => {
    const p = patch({ personal: { nationality: "GH" } });
    expect(mergeDegreePatch(p, null)).toBe(p);
  });
});
