import { describe, expect, it } from "vitest";
import { ProgramEditionSchema, type ProgramEdition } from "@/contracts";
import { factsToEditionPatch } from "../contract-adapter";
import { AiNotConfigured, type AiRun } from "../extraction";
import { makeAiRun, RunBudgetExceeded } from "../ai-adapter";
import { INGESTION_HANDLERS, registerIngestionHandlers } from "../prompts";
import { createIngestionService, IngestionError, type CatalogPort } from "../service";
import { InMemoryStore, PrismaStore, type PrismaLike } from "../store";
import { f, facts } from "./helpers";

const U = "0190c7a0-0000-7000-8000-000000000001";
const E1 = "0190c7a0-0000-7000-8000-000000000002";

function fakePrisma(): PrismaLike & { rows: { jobs: Map<string, Record<string, unknown>>; items: Map<string, Record<string, unknown>> } } {
  const jobs = new Map<string, Record<string, unknown>>();
  const items = new Map<string, Record<string, unknown>>();
  const mk = (m: Map<string, Record<string, unknown>>) => ({
    async upsert(a: { where: { id: string }; create: Record<string, unknown>; update: Record<string, unknown> }) {
      m.set(a.where.id, m.has(a.where.id) ? { ...m.get(a.where.id), ...a.update } : { createdAt: new Date(), ...a.create });
    },
    async findUnique(a: { where: { id: string } }) { return m.get(a.where.id) ?? null; },
    async findMany(a?: Record<string, unknown>) {
      const w = (a?.where ?? {}) as Record<string, unknown>;
      return [...m.values()].filter((r) => Object.entries(w).every(([k, v]) => r[k] === v));
    },
  });
  return { ingestionJob: mk(jobs), ingestionReviewItem: mk(items), rows: { jobs, items } };
}

const baseEdition = (over: Partial<ProgramEdition> = {}): ProgramEdition => ProgramEditionSchema.parse({
  id: E1, programId: U, programCode: "LTU-9001", academicYear: 2027, intakeTerm: "autumn", admissionPeriodId: U, status: "expected", reviewStatus: "draft",
  deadlines: {}, tuition: {}, requirements: {}, portal: { system: "universityadmissions", periodCode: "HT_2027", periodId: "31", programCode: "LTU-9001" }, ...over,
});

describe("contract adapter", () => {
  it("maps facts to contract-valid edition fields", () => {
    const patch = factsToEditionPatch(
      facts({ lateApplication: f({ at: "2027-02-01T23:59:00Z", timeZone: "Europe/Stockholm" }), applicationFee: f({ amountMinor: 90000, currency: "SEK" }), degreeLevel: f("master" as const), workExperienceMonths: f(24) }),
      "https://www.ltu.se/x",
    );
    const ed = ProgramEditionSchema.parse({ ...baseEdition(), ...patch });
    expect(ed.deadlines.application?.at).toBe("2027-01-15T23:59:00Z");
    expect(ed.deadlines.lateApplication?.at).toBe("2027-02-01T23:59:00Z");
    expect(ed.tuition.tuitionTotal).toEqual({ amountMinor: 28000000, currency: "SEK" });
    expect(ed.tuition.applicationFee).toEqual({ amountMinor: 90000, currency: "SEK" });
    expect(ed.requirements.languages[0]).toMatchObject({ test: "ielts_academic", minOverall: 6.5 });
    expect(ed.requirements.workExperienceYearsMin).toBe(2);
    expect(ed.requirements.documents[0]).toMatchObject({ type: "cv", required: true, pageLimit: 2 });
    expect(patch.needsVerification).toContain("minGrade"); // unknown fields are listed, not guessed
  });
});

describe("ai adapter", () => {
  const run = (cost = 1000, fail?: unknown) => (async () => { if (fail) throw fail; return { output: { ok: 1 }, meta: { modelId: "m", provider: "p", tokensIn: 1, tokensOut: 1, costMicroUsd: cost, latencyMs: 1, fallbackUsed: false, promptVersion: "v" } }; }) as never;
  it("tracks cost and enforces the cap", async () => {
    const b = { capMicroUsd: 1500, spentMicroUsd: 0 };
    const ai = makeAiRun(run(1000), b);
    expect((await ai("ingest.extract", {})).costUsd).toBeCloseTo(0.001);
    await ai("ingest.extract", {}); // 2000 now >= cap
    await expect(ai("ingest.extract", {})).rejects.toBeInstanceOf(RunBudgetExceeded);
  });
  it("maps gateway 'no route' to AiNotConfigured", async () => {
    const err = Object.assign(new Error("no route"), { name: "GatewayError", code: "NO_ROUTE" });
    await expect(makeAiRun(run(0, err))("ingest.extract", {})).rejects.toBeInstanceOf(AiNotConfigured);
    await expect(makeAiRun(run(0, new Error("other")))("ingest.extract", {})).rejects.toThrow("other");
  });
});

describe("handlers", () => {
  it("register all six task keys with schemas and build prompts", () => {
    const got: string[] = [];
    registerIngestionHandlers((t) => got.push(t));
    expect(got.sort()).toEqual(["ingest.escalate", "ingest.extract", "ingest.match", "ingest.summarize_diff", "scholarship.extract", "scholarship.extract_requirements"]);
    const m = (INGESTION_HANDLERS["ingest.extract"].build as unknown as (i: unknown) => { messages: { content: string }[] })({ pageText: "hello", url: "https://x.test" });
    expect(m.messages[0].content).toContain("https://x.test");
  });
});

describe("service with store, ai and catalog ports", () => {
  const page = { url: "https://www.ltu.se/x", text: "text q CV", programCode: "LTU-9001", admissionPeriod: "ht27" };
  const out = { facts: { credits: f(120), durationMonths: f(24), tuitionCurrency: f("SEK"), tuitionTotal: f(280000), deadlines: f([{ round: "main", at: "2099-01-15T23:59:00Z", timeZone: "Europe/Stockholm" }]) }, scholarshipsFound: [], applicationSteps: [], notes: [], editorial: null };
  const catalog = () => {
    const calls: string[] = [];
    let ed = baseEdition();
    const port: CatalogPort = {
      async getEdition() { return { edition: ed }; },
      async upsertEdition(e) { calls.push("upsert"); ed = e; return e; },
      async publishEdition() { calls.push("publish"); ed = { ...ed, reviewStatus: "published" }; return ed; },
    };
    return { port, calls, get ed() { return ed; } };
  };

  it("reports AI not configured instead of failing", async () => {
    const s = createIngestionService();
    expect(s.aiConfigured()).toBe(false);
    expect(await s.extractPage({ page })).toMatchObject({ status: "ai_not_configured", item: null });
  });
  it("extract -> approve -> apply (draft) -> publish through the catalog port; never publishes earlier", async () => {
    const c = catalog();
    const ai: AiRun = async () => ({ output: out, costUsd: 0.002 });
    const s = createIngestionService({ store: new InMemoryStore(), catalog: c.port, aiRun: ai, now: () => new Date("2026-12-22T00:00:00Z") });
    const r = await s.extractPage({ page, editionId: E1 });
    expect(r.status).toBe("extracted");
    expect(r.costMicroUsd).toBe(2000);
    const id = r.item!.id;
    await expect(s.applyItem(id, "admin")).rejects.toMatchObject({ code: "NOT_REVIEWED" });
    await expect(s.publishReviewed(E1, "admin")).rejects.toMatchObject({ code: "NOT_REVIEWED" }); // pending
    await s.approve(id, "admin");
    expect(c.calls).toEqual([]); // approving writes nothing
    const applied = await s.applyItem(id, "admin");
    expect(applied.reviewStatus).toBe("in_review");
    expect(applied.tuition.tuitionTotal?.amountMinor).toBe(28000000);
    expect(c.calls).toEqual(["upsert"]);
    await expect(s.publishReviewed(E1, "")).rejects.toBeInstanceOf(IngestionError);
    const pub = await s.publishReviewed(E1, "admin");
    expect(pub.reviewStatus).toBe("published");
    expect(c.calls).toEqual(["upsert", "publish"]);
  });
  it("without a catalog port, apply/publish refuse", async () => {
    const s = createIngestionService();
    await expect(s.publishReviewed(E1, "a")).rejects.toMatchObject({ code: "CATALOG_UNAVAILABLE" });
  });
});

describe("PrismaStore (fake client)", () => {
  it("round-trips jobs and items losslessly, maps statuses, filters by contract kind", async () => {
    const db = fakePrisma();
    const s = createIngestionService({ store: new PrismaStore(db) });
    const job = await s.startIngestion({ kind: "si_pdf", content: "University | Programme | Code | Credits\nLuleå University of Technology | Applied AI | LTU-97396 | 120", costCapMicroUsd: 5_000_000 }, "a");
    expect(await s.getJob(job.id)).toMatchObject({ id: job.id, kind: "si_pdf", status: "needs_review", counts: { extracted: 1 } });
    const [item] = (await s.listReviewItems({ jobId: job.id })).items;
    expect(item).toMatchObject({ kind: "si_row", status: "pending", subject: { label: "Applied AI" } });
    await s.approve(item.id, U);
    const row = [...db.rows.items.values()][0];
    expect(row).toMatchObject({ status: "accepted", kind: "link_unmatched", decidedBy: U });
    expect((await s.listReviewItems({ status: "approved" })).items).toHaveLength(1);
    expect((await s.listReviewItems({ kind: "new_edition" })).items).toHaveLength(0);
    const j = [...db.rows.jobs.values()][0];
    expect(j).toMatchObject({ status: "running" });
    expect((await s.listJobs()).totals.count).toBe(1);
  });
  it("stores reject reasons in decisionNote", async () => {
    const db = fakePrisma();
    const s = createIngestionService({ store: new PrismaStore(db) });
    const job = await s.startIngestion({ kind: "si_pdf", content: "University | Programme | Code | Credits\nLuleå University of Technology | Applied AI | LTU-97396 | 120" }, "a");
    const [item] = (await s.listReviewItems({ jobId: job.id })).items;
    await s.reject(item.id, U, "wrong list");
    expect(await s.rejectReason(item.id)).toBe("wrong list");
    expect([...db.rows.items.values()][0].decisionNote).toBe("wrong list");
  });
});

describe("configureIngestion", () => {
  it("wires the service, registers handlers and uses the catalog port", async () => {
    const { configureIngestion } = await import("../configure");
    const { getIngestion } = await import("../index");
    void getIngestion;
    const calls: string[] = [];
    const svc = configureIngestion({
      db: null, dbMode: "memory", now: () => new Date("2026-12-22T00:00:00Z"),
      aiRun: (async () => { throw Object.assign(new Error("x"), { name: "GatewayError", code: "NO_ROUTE" }); }) as never,
      apis: { catalog: { getEdition: async () => null, upsertEdition: async (e: unknown) => e, publishEdition: async () => { calls.push("p"); } } } as never,
    } as never);
    expect(svc.aiConfigured()).toBe(true);
    const r = await svc.extractPage({ page: { url: "https://x.test", text: "t q CV", programCode: "A-1", admissionPeriod: "ht27" } });
    expect(r.status).toBe("ai_not_configured");
  });
});
