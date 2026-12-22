import { describe, expect, it } from "vitest";
import type { MatchResult } from "@/contracts";
import { matchImpact } from "./impact";

const m = (id: string, verdict: string) => ({ programEditionId: id, eligibility: { verdict } }) as unknown as MatchResult;

describe("matchImpact", () => {
  it("reports added, removed, improved and worsened matches", () => {
    const r = matchImpact([m("a", "unclear"), m("b", "eligible"), m("c", "eligible")], [m("a", "eligible"), m("b", "not_eligible"), m("d", "eligible")]);
    expect(r).toMatchObject({ added: ["d"], removed: ["c"], improved: ["a"], worsened: ["b"], changed: true });
  });
  it("is unchanged when nothing moved", () => {
    expect(matchImpact([m("a", "eligible")], [m("a", "eligible")]).changed).toBe(false);
  });
});
