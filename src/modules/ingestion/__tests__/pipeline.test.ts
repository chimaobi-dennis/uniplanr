import { describe, expect, it } from "vitest";
import { extractProgram, extractScholarshipRequirements, withRetry, type AiRun } from "../extraction";
import { validateFacts } from "../validation";
import { InMemoryIngestionRepository } from "../repository";
import { ReviewError, ReviewQueue } from "../review-queue";
import { cloneToDraft } from "../rollforward";
import { edition, f, facts, program } from "./helpers";

const now = new Date("2026-12-22T00:00:00Z");
const page = { url: "https://www.ltu.se/x", text: "page text. The fixture quote is q. q2. CV", programCode: "LTU-1", admissionPeriod: "ht27" };
const goodOut = () => ({
  facts: {
    credits: f(120), durationMonths: f(24), tuitionCurrency: f("SEK"), tuitionTotal: f(280000),
    deadlines: f([{ round: "main", at: "2027-01-15T23:59:00Z", timeZone: "Europe/Stockholm" }]),
  },
  scholarshipsFound: [{ name: "LTU Award", funder: "LTU", coverage: "50%", eligibilityText: null, deadline: null, url: null, quote: "LTU Award 50%" }],
  applicationSteps: [{ text: "Send by post", quote: "send by post", separateUniversityApplication: true }],
  notes: [],
  editorial: { about: "Great programme", campus: null, studentLife: null, career: null, keywords: ["ai"], aiDrafted: true, humanApproved: true },
});

describe("validation", () => {
  it("rules fire", () => {
    const bad = facts({
      durationMonths: f(6), deadlines: f([{ round: "m", at: "2020-01-01T00:00:00Z", timeZone: "Europe/Stockholm" }]),
      tuitionCurrency: f("XXX"), languageTests: f([{ test: "IELTS", minOverall: 12, minSubscore: null }]),
      tuitionFirstInstalment: f(999999),
    });
    const rules = validateFacts(bad, { now, programCode: "A", existingCodes: ["A"] }).map((i) => i.rule);
    expect(rules).toEqual(expect.arrayContaining(["credits_vs_duration", "deadline_future", "fee_currency", "language_score_range", "fee_order", "duplicate_code"]));
    expect(validateFacts(facts(), { now })).toEqual([]);
  });
});

describe("extraction orchestration", () => {
  it("extracts, keeps editorial lane separate and forced unapproved", async () => {
    const ai: AiRun = async () => ({ output: goodOut(), costUsd: 0.004 });
    const r = await extractProgram({ ai, page, now });
    expect(r.status).toBe("extracted");
    expect(r.program!.facts.credits.value).toBe(120);
    expect(r.program!.facts.documents.status).toBe("unknown");
    expect(r.program!.editorial).toMatchObject({ aiDrafted: true, humanApproved: false });
    expect(r.program!.scholarshipsFound).toHaveLength(1);
    expect(r.program!.applicationSteps[0].separateUniversityApplication).toBe(true);
    expect(r.issues).toEqual([]);
  });
  it("drops values without a quote (never guesses) and flags validation errors", async () => {
    const out = goodOut();
    out.facts.credits = { value: 120, quote: null as unknown as string, confidence: 0.9, status: "extracted" };
    out.facts.durationMonths = f(6);
    const r = await extractProgram({ ai: async () => ({ output: out }), page, now });
    expect(r.program!.facts.credits).toMatchObject({ value: null, status: "unknown" });
    expect(r.issues.map((i) => i.rule)).toContain("no_source_quote");
  });
  it("escalates only low-confidence fields", async () => {
    const out = goodOut();
    out.facts.tuitionTotal = f(280000, "q", 0.4);
    const calls: string[] = [];
    const ai: AiRun = async (task, input) => {
      calls.push(task);
      if (task === "ingest.escalate") {
        expect((input as { fields: string[] }).fields).toEqual(["tuitionTotal"]);
        return { output: { facts: { tuitionTotal: f(290000, "q2", 0.95) } }, costUsd: 0.02 };
      }
      return { output: out, costUsd: 0.004 };
    };
    const r = await extractProgram({ ai, page, now });
    expect(calls).toEqual(["ingest.extract", "ingest.escalate"]);
    expect(r.program!.facts.tuitionTotal.value).toBe(290000);
    expect(r.costUsd).toBeCloseTo(0.024);
  });
  it("skips unchanged content hash at zero cost; fails safely on bad output", async () => {
    const ai: AiRun = async () => ({ output: goodOut() });
    const first = await extractProgram({ ai, page, now });
    const again = await extractProgram({ ai: async () => { throw new Error("should not run"); }, page, now, previousHash: first.contentHash });
    expect(again).toMatchObject({ status: "skipped_unchanged", costUsd: 0 });
    expect((await extractProgram({ ai: async () => ({ output: { facts: 5 } }), page, now })).status).toBe("failed");
    expect((await extractProgram({ ai: async () => { throw new Error("boom"); }, page, now })).error).toBe("boom");
  });
  it("retries with backoff", async () => {
    let n = 0;
    const waits: number[] = [];
    const v = await withRetry(async () => { if (++n < 3) throw new Error("x"); return "ok"; }, { sleep: async (ms) => { waits.push(ms); }, baseMs: 10 });
    expect(v).toBe("ok");
    expect(waits).toEqual([10, 20]);
  });
});

describe("scholarship requirements", () => {
  const unknown = { value: null, quote: null, confidence: 0, status: "unknown" };
  const req = (over: object = {}) => ({
    applicationMode: "separate_application", applyUrl: unknown, needsAccount: unknown, eligibilityCriteria: [], documents: [], essayPrompts: [],
    references: unknown, selectionCriteria: [], deadlines: [], award: unknown, renewal: unknown, ...over,
  });
  it("flags missing apply URL and past deadlines; keeps unknowns", async () => {
    const r = await extractScholarshipRequirements({
      ai: async () => ({ output: req({ deadlines: [{ kind: "submission", at: "2020-01-01T00:00:00Z", dependsOnAdmission: false, timeZone: null, quote: "q" }] }) }),
      sources: [], now,
    });
    expect(r.issues.map((i) => i.rule).sort()).toEqual(["apply_url_missing", "deadline_future"]);
    expect(r.requirements?.award.status).toBe("unknown");
  });
});

describe("review queue and publish", () => {
  async function setup() {
    const repo = new InMemoryIngestionRepository();
    await repo.savePrograms(program("p1", "Applied AI", "Luleå University of Technology", [["LTU-1", "ht26"]]));
    const prev = edition("e1", "p1", "LTU-1");
    await repo.saveEdition(prev);
    const draft = cloneToDraft(prev, "e2", "ht27", "2027/28");
    draft.programCode = "LTU-2";
    await repo.saveEdition(draft);
    let t = 0;
    const q = new ReviewQueue({ repo, now: () => new Date(2026, 11, 22, 10, t++) });
    return { repo, q };
  }
  const newFacts = () => ({
    deadlines: f([{ round: "main", at: "2028-01-15T23:59:00Z", timeZone: "Europe/Stockholm" }]),
    tuitionTotal: f(290000), tuitionFirstInstalment: f(72500), tuitionCurrency: f("SEK"), startDate: f("2027-08-30"), endDate: f("2029-06-15"),
    languageTests: f([{ test: "IELTS", minOverall: 6.5, minSubscore: 5.5 }]), documents: f([]),
  });

  it("never publishes unreviewed, then publishes with event after accept", async () => {
    const { repo, q } = await setup();
    await expect(q.publish("e2", "admin1")).rejects.toThrow(ReviewError); // draft
    const item = await q.create({ kind: "diff", editionId: "e2", programId: "p1", proposed: newFacts() });
    await q.accept(item.id, "admin1");
    expect((await repo.getEdition("e2"))!.reviewStatus).toBe("in_review");
    const pub = await q.publish("e2", "admin1");
    expect(pub.reviewStatus).toBe("published");
    expect(repo.events).toHaveLength(1);
    expect(repo.events[0]).toMatchObject({ type: "edition.published", editionId: "e2", programId: "p1" });
    expect((repo.events[0] as { changedFields: string[] }).changedFields).toEqual(expect.arrayContaining(["programCode", "deadlines"]));
    expect((await repo.getProgram("p1"))!.codeHistory.map((h) => h.code)).toEqual(["LTU-1", "LTU-2"]);
    await expect(q.publish("e2", "admin1")).rejects.toThrow(/already/);
  });
  it("blocks publish with pending items or unverified fields; requires actor", async () => {
    const { repo, q } = await setup();
    const a = await q.create({ kind: "diff", editionId: "e2", proposed: { tuitionTotal: f(1) } });
    await q.accept(a.id, "x");
    await q.create({ kind: "diff", editionId: "e2" });
    await expect(q.publish("e2", "x")).rejects.toThrow(/pending/);
    const e = (await repo.listItems({ status: "pending" }))[0];
    await q.reject(e.id, "wrong match", "x");
    await expect(q.publish("e2", "x")).rejects.toThrow(/need verification/); // cloned time-sensitive fields still flagged
    await expect(q.publish("e2", "")).rejects.toThrow(/actor/);
  });
  it("edit applies admin values and marks edited; reject needs a reason", async () => {
    const { repo, q } = await setup();
    const i = await q.create({ kind: "diff", editionId: "e2", issues: [{ rule: "r", field: "x", severity: "error", message: "m" }] });
    await expect(q.accept(i.id, "x")).rejects.toThrow(/validation/);
    await q.edit(i.id, { tuitionTotal: f(300000) }, "x");
    expect((await repo.getEdition("e2"))!.facts.tuitionTotal).toMatchObject({ value: 300000, status: "edited" });
    const j = await q.create({ kind: "new" });
    await expect(q.reject(j.id, " ", "x")).rejects.toThrow(/reason/);
  });
  it("bulk accept refuses anomalies and non-diff kinds", async () => {
    const { q } = await setup();
    const ok = await q.create({ kind: "diff", editionId: "e2", proposed: { tuitionTotal: f(2) } });
    const an = await q.create({ kind: "diff", editionId: "e2", anomalies: [{ kind: "fee_change_over_25pct", detail: "d" }] });
    const amb = await q.create({ kind: "match_ambiguous" });
    const r = await q.bulkAccept([ok.id, an.id, amb.id], "x");
    expect(r.accepted).toEqual([ok.id]);
    expect(r.refused.map((x) => x.id).sort()).toEqual([an.id, amb.id].sort());
  });
});

describe("late application and application fee", () => {
  it("validates shapes (minor units, future late deadline)", () => {
    const ok = facts({ lateApplication: f({ at: "2027-02-01T23:59:00Z", timeZone: "Europe/Stockholm" }), applicationFee: f({ amountMinor: 90000, currency: "SEK" }) });
    expect(validateFacts(ok, { now })).toEqual([]);
    const bad = facts({ lateApplication: f({ at: "2020-02-01T23:59:00Z", timeZone: "Europe/Stockholm" }), applicationFee: f({ amountMinor: 100, currency: "ZZZ" }) });
    expect(validateFacts(bad, { now }).map((i) => i.field)).toEqual(["lateApplication", "applicationFee"]);
  });
});
