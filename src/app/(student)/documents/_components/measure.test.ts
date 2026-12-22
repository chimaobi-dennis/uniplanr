import { describe, expect, it } from "vitest";
import { limitStatus, wordCount } from "@/modules/documents";
import { countWords, liveLimit } from "./measure";

describe("client measure parity with the module", () => {
  const samples = ["", "Hello world.", "One [add result] two three.", "Åsa's well-known résumé, 12% better.", "word ".repeat(1100)];
  it("counts words the same way (placeholders excluded)", () => {
    for (const s of samples) expect(countWords(s)).toBe(wordCount(s.replace(/\[[^\[\]\n]{2,120}\]/g, " ")));
  });
  it("applies limits the same way", () => {
    for (const s of samples) for (const lim of [{ wordLimit: 50 }, { pageLimit: 2 }, { wordLimit: 600, pageLimit: 1 }, {}]) {
      const a = liveLimit(s, lim.wordLimit, lim.pageLimit); const b = limitStatus(s, lim);
      expect([a.within, a.state, a.words]).toEqual([b.within, b.state, b.words]);
    }
  });
});
