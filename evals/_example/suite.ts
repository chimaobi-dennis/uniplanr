import { check, defineSuite, exact, llmJudge, numericTolerance, setOverlap } from "../_harness";

/** Tiny example: a toy "system under test" that adds numbers, tags words and writes a sentence. Copy this folder's shape for a real suite. */
type In = { a: number; b: number; words: string[]; name: string };
type Out = { sum: number; longWords: string[]; greeting: string };

export default defineSuite<In, Out>({
  name: "_example",
  version: "1",
  dataset: "dataset.jsonl",
  run: (i, ctx) => {
    ctx.addCost(0); // live suites report real spend here
    return { sum: i.a + i.b, longWords: i.words.filter((w) => w.length > 4), greeting: `Hello ${i.name}, welcome to Uniplanr.` };
  },
  scorers: [
    exact<Out>({ name: "sum", actual: (o) => o.sum, expected: ({ case: c }) => (c.expected as { sum: number }).sum }),
    numericTolerance<Out>({ name: "sum-tol", actual: (o) => o.sum, expected: (c) => (c.expected as { sum: number }).sum, abs: 0.001 }),
    setOverlap<Out>({ name: "long-words", actual: (o) => o.longWords, expected: (c) => (c.expected as { longWords: string[] }).longWords }),
    check<Out>("no-placeholder", ({ output }) => !/lorem|TODO/i.test(output.greeting)),
    llmJudge<Out>({ name: "greeting-judge", rubric: "Greets the user by name", passAt: 1 }),
  ],
  thresholds: { passRate: 1, tagPassRate: { core: 1 } },
});
