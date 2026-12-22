import { join } from "node:path";
import { check, defineSuite, setOverlap } from "../_harness";
import { InMemoryGuideRepository, createGuide, acceptOffer, recordOutcome, loadSeed } from "../../src/modules/guides";
import type { GuideEnv } from "../../src/modules/guides";
import { KnowledgeStore, loadKnowledgeSeed } from "../../src/modules/knowledge";

type PlanIn = { kind: "plan"; facts: Record<string, unknown>; features: Record<string, boolean>; editions: Record<string, Record<string, string>>; accept?: string; now: string };
type SearchIn = { kind: "search"; query: string };
type In = PlanIn | SearchIn;
type Out = { stepKeys: string[]; due: Record<string, string | null>; top?: string };

const TZ = "Europe/Stockholm";
const seed = loadSeed(join(process.cwd(), "content/step-templates"), { maxProgrammes: 99 });
const store = new KnowledgeStore();
const ready = (async () => { for (const e of loadKnowledgeSeed(join(process.cwd(), "content/knowledge"))) await store.put(e); })();

export default defineSuite<In, Out>({
  name: "guides",
  version: "1",
  dataset: "dataset.jsonl",
  run: async (input) => {
    await ready;
    if (input.kind === "search") {
      const hits = await store.searchKnowledge(input.query, { includeUnpublished: true });
      return { stepKeys: hits.map((h) => h.entryId), due: {}, top: hits[0]?.entryId };
    }
    const env: GuideEnv = {
      templates: seed.templates, tracks: seed.tracks, now: () => input.now, features: input.features, portalMaxProgrammes: 99,
      editions: Object.fromEntries(Object.entries(input.editions).map(([id, d]) => [id, { editionId: id, universityId: `u-${id}`, deadlines: Object.fromEntries(Object.entries(d).map(([k, at]) => [k, { at, timeZone: TZ }])) }])),
    };
    let g = await createGuide(new InMemoryGuideRepository(), { userId: "eval", facts: input.facts, programmes: Object.keys(input.editions).map((editionId) => ({ editionId })) }, env);
    if (input.accept) g = acceptOffer(recordOutcome(g, input.accept, "admitted", env), input.accept, env).guide;
    return { stepKeys: g.steps.map((s) => s.instanceKey), due: Object.fromEntries(g.steps.map((s) => [s.instanceKey, s.due?.at ?? null])) };
  },
  scorers: [
    setOverlap<Out>({ name: "steps-recall", metric: "recall", actual: (o) => o.stepKeys, expected: (c) => (c.expected as { steps?: string[] }).steps ?? [] }),
    check<Out>("due-dates", ({ case: c, output }) => {
      const want = (c.expected as { due?: Record<string, string> }).due;
      return !want || Object.entries(want).every(([k, v]) => output.due[k] === v);
    }),
    check<Out>("top-entry", ({ case: c, output }) => {
      const want = (c.expected as { top?: string }).top;
      return !want || output.top === want;
    }),
    check<Out>("no-forbidden-steps", ({ case: c, output }) => {
      const no = (c.expected as { absent?: string[] }).absent ?? [];
      return no.every((k) => !output.stepKeys.includes(k));
    }),
  ],
  thresholds: { passRate: 1 },
});
