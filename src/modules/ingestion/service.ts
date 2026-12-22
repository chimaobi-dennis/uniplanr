import type { AnomalyFlag, IngestionJob, Page, PageRequest, ProgramEdition, ReviewItem as ContractReviewItem } from "@/contracts";
import type { IngestionApi } from "./api";
import { factsToEditionPatch } from "./contract-adapter";
import { extractProgram, type AiRun, type PageInput } from "./extraction";
import { InMemoryStore, type IngestionStore, type StoredItem } from "./store";
import { datesShiftedOneYear, type FieldDiff } from "./diff";
import { matchListingToProgram, type AiMatchFn, type Listing } from "./matching";
import { parseListing } from "./portal/parse-listing";
import { parseSiTableText, type SiAiFallback, type SiRow } from "./pdf/si-table";
import { previewCost, rollForward, type CostPreview, type RollForwardRow } from "./rollforward";
import { matchSiRows, type CatalogueEdition, type SiMatch } from "./si-match";
import type { Edition, ExtractedFacts, Program } from "./types";

export class IngestionError extends Error {
  constructor(public code: "BUDGET_EXCEEDED" | "NOT_FOUND" | "INVALID" | "ALREADY_DECIDED" | "NOT_REVIEWED" | "CATALOG_UNAVAILABLE", message: string) {
    super(message);
  }
}

const MICRO = 1_000_000;
/** Rough cost model in micro-USD, used for the pre-run estimate (real spend comes from ai.run usage). */
export const COST_MICRO = { perListingRow: 4_000, perAmbiguousMatch: 1_000, perDiffSummary: 800 };

type Source = Parameters<IngestionApi["startIngestion"]>[0];

export interface JobList {
  jobs: IngestionJob[];
  totals: { count: number; byStatus: Record<string, number>; estimatedCostMicroUsd: number };
}

export interface PrepareNextIntakeInput {
  admissionPeriodId: string;
  /** new programCode -> draft edition id in the catalog (so items can be applied later). */
  draftEditionIds?: Record<string, string>;
  programs: Program[];
  prevEditions: Edition[];
  listings: Listing[];
  newFacts: Record<string, ExtractedFacts>; // by new program code
  newHashes?: Record<string, string>; // prevEditionId -> fresh content hash
  costCapMicroUsd?: number;
  actorId: string;
}

export interface IngestionService extends IngestionApi {
  listJobs(): Promise<JobList>;
  /** Roll-forward: returns the job and queued ReviewItems (match_or_create / discontinued / edition_diff). Never publishes. */
  prepareNextIntake(input: PrepareNextIntakeInput): Promise<{ job: IngestionJob; items: ContractReviewItem[]; preview: CostPreview }>;
  /** Single ambiguous-listing resolution item. */
  matchListing(listing: Listing, programs: Program[], jobId?: string): Promise<ContractReviewItem>;
  /** Parse SI table text (pdf text extraction happens upstream). AI fallback is injected where wired. */
  parseSiPdf(input: { text: string }): SiRow[];
  /** Same matcher the SI wizard can call. */
  matchSiRows(rows: SiRow[], editions: CatalogueEdition[]): SiMatch[];
  rejectReason(itemId: string): Promise<string | null>;
  /** Extract one page with the injected AI, queue the result as a review item. Reports "ai_not_configured" instead of failing. */
  extractPage(input: { jobId?: string; page: PageInput; editionId?: string; previousHash?: string | null; label?: string }): Promise<{ status: string; item: ContractReviewItem | null; costMicroUsd: number; error?: string }>;
  /** Write approved item values into the draft edition through the catalog port (does not publish). */
  applyItem(itemId: string, actorId: string): Promise<ProgramEdition>;
  /** Publish a human-reviewed edition via catalog.publishEdition (which emits edition.published). Refuses while items are pending. */
  publishReviewed(editionId: string, actorId: string): Promise<ProgramEdition>;
  /** True when an AI function was supplied. */
  aiConfigured(): boolean;
}

/** Catalog write port (WS-J2). `publishEdition` is the only place `edition.published` is emitted. */
export interface CatalogPort {
  getEdition(id: string): Promise<{ edition: ProgramEdition } | null>;
  upsertEdition(edition: ProgramEdition, actorId: string): Promise<ProgramEdition>;
  publishEdition(editionId: string, actorId: string): Promise<ProgramEdition>;
}

export interface ServiceDeps {
  now?: () => Date;
  store?: IngestionStore;
  catalog?: CatalogPort;
  aiRun?: AiRun;
}

/** AI helpers built on an injected AiRun (task keys: ingest.match, ingest.summarize_diff, scholarship.extract). */
export const aiMatchFrom = (ai: AiRun): AiMatchFn => async (i) => (await ai("ingest.match", i)).output as Awaited<ReturnType<AiMatchFn>>;
export const aiSummarizeFrom = (ai: AiRun) => async (diffs: FieldDiff[], anomalies: unknown[]) => ((await ai("ingest.summarize_diff", { diffs, anomalies })).output as { summary: string }).summary;
export const siFallbackFrom = (ai: AiRun): SiAiFallback => async (lines) => ((await ai("scholarship.extract", { lines })).output as { rows: SiRow[] }).rows;

const toFlags = (kinds: string[]): AnomalyFlag[] => kinds as AnomalyFlag[];

function toContractDiffs(diffs: FieldDiff[]): ContractReviewItem["diffs"] {
  return diffs.map((d) => ({
    path: d.field,
    before: d.before,
    after: d.after,
    expected: (d.field === "deadlines" || d.field === "startDate" || d.field === "endDate") && datesShiftedOneYear(d.before, d.after),
  }));
}

export function createIngestionService(deps: ServiceDeps = {}): IngestionService {
  const store: IngestionStore = deps.store ?? new InMemoryStore();
  const now = () => (deps.now?.() ?? new Date()).toISOString();
  const nid = () => crypto.randomUUID();

  async function newJob(source: Source, estimate: number, status: IngestionJob["status"], counts: IngestionJob["counts"]): Promise<IngestionJob> {
    const job: IngestionJob = {
      id: nid(), kind: source.kind, sourceUrl: source.url, admissionPeriodId: source.admissionPeriodId, status, counts,
      estimatedCostMicroUsd: estimate, costCapMicroUsd: source.costCapMicroUsd, startedAt: now(),
    };
    await store.putJob(job);
    return job;
  }
  async function put(i: Omit<ContractReviewItem, "id" | "status">): Promise<ContractReviewItem> {
    const item = { ...i, id: nid(), status: "pending" as const } as ContractReviewItem;
    await store.putItem(item);
    return item;
  }
  function refuseOverCap(estimate: number, cap?: number) {
    if (cap != null && estimate > cap) throw new IngestionError("BUDGET_EXCEEDED", `estimate ${estimate} micro-USD exceeds cap ${cap}`);
  }
  function itemFromRow(jobId: string, r: RollForwardRow, newFacts?: ExtractedFacts, draftId?: string): Promise<ContractReviewItem> {
    const label = r.listing?.name ?? r.programId ?? "programme";
    if (r.kind === "missing_this_year") {
      return put({ jobId, kind: "discontinued", subject: { type: "program", id: r.programId ?? undefined, label }, proposed: { maybeDiscontinued: true }, diffs: [], evidence: [], anomalies: ["not_listed_this_year"], summary: r.summary });
    }
    if (r.kind === "ambiguous" || r.kind === "new_program") {
      return put({
        jobId, kind: r.kind === "ambiguous" ? "match_or_create" : "new_edition",
        subject: { type: "program", id: r.programId ?? undefined, label },
        proposed: { listing: r.listing, candidateProgramId: r.programId, verdict: r.match?.verdict, confidence: r.match?.confidence, preselected: r.match?.preselected ?? false },
        diffs: [], evidence: [], anomalies: [], summary: r.summary,
      });
    }
    return put({
      jobId, kind: "edition_diff", subject: { type: "program_edition", id: draftId ?? r.prevEditionId ?? undefined, label },
      proposed: { programCode: r.listing?.programCode, bulkAcceptable: r.bulkAcceptable, facts: newFacts }, diffs: toContractDiffs(r.diffs),
      evidence: [], anomalies: toFlags(r.anomalies.map((a) => a.kind)), summary: r.summary,
    });
  }

  const decide = async (id: string, status: "approved" | "rejected" | "edited", actorId: string, patch: Partial<StoredItem> = {}) => {
    const i = await store.getItem(id);
    if (!i) throw new IngestionError("NOT_FOUND", `review item ${id} not found`);
    if (i.status !== "pending") throw new IngestionError("ALREADY_DECIDED", `review item ${id} already ${i.status}`);
    const n = { ...i, ...patch, status, decidedBy: actorId, decidedAt: now() } as StoredItem;
    await store.putItem(n);
    return n;
  };
  const strip = (i: StoredItem): ContractReviewItem => {
    const c = { ...i };
    delete c.note;
    return c;
  };
  const needCatalog = () => {
    if (!deps.catalog) throw new IngestionError("CATALOG_UNAVAILABLE", "catalog port is not configured");
    return deps.catalog;
  };

  return {
    async startIngestion(source) {
      if (source.kind === "portal_listing" || source.kind === "manual_html") {
        if (!source.content) return newJob(source, 0, "queued", {});
        const parsed = parseListing(source.content);
        const estimate = parsed.programs.length * COST_MICRO.perListingRow;
        refuseOverCap(estimate, source.costCapMicroUsd);
        const job = await newJob(source, estimate, "needs_review", { fetched: parsed.totalCards, extracted: parsed.programs.length, queued: parsed.programs.length, failed: parsed.skipped.length });
        for (const p of parsed.programs) await put({ jobId: job.id, kind: "new_edition", subject: { type: "program_edition", label: p.name }, proposed: p, diffs: [], evidence: [], anomalies: [], summary: `${p.university}, ${p.programCode}` });
        return job;
      }
      if (source.kind === "si_pdf") {
        if (!source.content) return newJob(source, 0, "queued", {});
        const rows = parseSiTableText(source.content);
        const job = await newJob(source, 0, "needs_review", { fetched: 1, extracted: rows.rows.length, queued: rows.rows.length + rows.unparsedLines.length });
        for (const r of rows.rows) await put({ jobId: job.id, kind: "si_row", subject: { type: "program", label: r.programName }, proposed: r, diffs: [], evidence: [], anomalies: [], summary: `${r.university}${r.programCode ? ", " + r.programCode : ""}` });
        for (const u of rows.unparsedLines) await put({ jobId: job.id, kind: "si_row", subject: { type: "program", label: "unreadable line" }, proposed: { unparsed: u.text, page: u.page }, diffs: [], evidence: [], anomalies: [], summary: "Could not parse; review manually" });
        return job;
      }
      // csv, university_page: queued for the fetch/extract worker
      return newJob(source, 0, "queued", {});
    },
    getJob: (id) => store.getJob(id),
    async listJobs() {
      const list = await store.listJobs();
      const byStatus: Record<string, number> = {};
      for (const j of list) byStatus[j.status] = (byStatus[j.status] ?? 0) + 1;
      return { jobs: list, totals: { count: list.length, byStatus, estimatedCostMicroUsd: list.reduce((s, j) => s + (j.estimatedCostMicroUsd ?? 0), 0) } };
    },
    async listReviewItems(f, page?: Partial<PageRequest>): Promise<Page<ContractReviewItem>> {
      const all = (await store.listItems(f)).map(strip);
      const start = page?.cursor ? Number(page.cursor) : 0;
      const limit = page?.limit ?? 50;
      return { items: all.slice(start, start + limit), nextCursor: start + limit < all.length ? String(start + limit) : null };
    },
    // approve never publishes: publishing is a separate human action
    async approve(id, actorId) { return strip(await decide(id, "approved", actorId)); },
    async reject(id, actorId, reason) {
      if (!reason?.trim()) throw new IngestionError("INVALID", "a reject reason is required");
      return strip(await decide(id, "rejected", actorId, { note: reason }));
    },
    async edit(id, proposed, actorId) { return strip(await decide(id, "edited", actorId, { proposed })); },
    async scheduleRefresh() {},
    rejectReason: async (id) => (await store.getItem(id))?.note ?? null,
    aiConfigured: () => !!deps.aiRun,

    async prepareNextIntake(inp) {
      const preview = previewCost({
        prevEditions: inp.prevEditions.map((e) => ({ id: e.id, contentHash: e.sourceUrls.find((s) => s.contentHash)?.contentHash ?? null })),
        newHashes: inp.newHashes ?? {}, ambiguousExpected: 0, capUsd: (inp.costCapMicroUsd ?? Number.MAX_SAFE_INTEGER) / MICRO,
      });
      const estimateMicro = Math.round(preview.estimateUsd * MICRO);
      refuseOverCap(estimateMicro, inp.costCapMicroUsd);
      const rows = await rollForward({
        programs: inp.programs, prevEditions: inp.prevEditions, listings: inp.listings, newFacts: inp.newFacts,
        ai: deps.aiRun ? { match: aiMatchFrom(deps.aiRun), summarize: aiSummarizeFrom(deps.aiRun) } : undefined,
      });
      const job = await newJob({ kind: "portal_listing", admissionPeriodId: inp.admissionPeriodId, costCapMicroUsd: inp.costCapMicroUsd }, estimateMicro, "needs_review", {
        fetched: inp.listings.length, matched: rows.filter((r) => r.kind === "matched").length, queued: rows.length,
      });
      const items: ContractReviewItem[] = [];
      for (const r of rows) {
        const code = r.listing?.programCode;
        items.push(await itemFromRow(job.id, r, code ? inp.newFacts[code] : undefined, code ? inp.draftEditionIds?.[code] : undefined));
      }
      return { job, items, preview };
    },
    async matchListing(listing, programs, jobId = "adhoc") {
      const m = matchListingToProgram(listing, programs);
      return put({
        jobId, kind: "match_or_create", subject: { type: "program", id: m.programId ?? undefined, label: listing.name },
        proposed: { listing, verdict: m.verdict, confidence: m.confidence, candidates: m.candidates, evidence: m.evidence },
        diffs: [], evidence: [], anomalies: [], summary: m.verdict === "same" ? "Matches existing programme" : m.verdict === "unsure" ? "Match or create new?" : "New programme",
      });
    },
    parseSiPdf: ({ text }) => parseSiTableText(text).rows,
    matchSiRows,

    async extractPage(inp) {
      if (!deps.aiRun) return { status: "ai_not_configured", item: null, costMicroUsd: 0, error: "AI is not configured" };
      const r = await extractProgram({ ai: deps.aiRun, page: inp.page, now: deps.now?.() ?? new Date(), previousHash: inp.previousHash });
      const cost = Math.round(r.costUsd * MICRO);
      if (r.status !== "extracted" || !r.program) return { status: r.status, item: null, costMicroUsd: cost, error: r.error };
      const blocking = r.issues.filter((i) => i.severity === "error");
      const item = await put({
        jobId: inp.jobId ?? "adhoc", kind: inp.editionId ? "edition_diff" : "new_edition",
        subject: { type: "program_edition", id: inp.editionId, label: inp.label ?? inp.page.programCode },
        proposed: { programCode: inp.page.programCode, facts: r.program.facts, issues: r.issues, scholarshipsFound: r.program.scholarshipsFound, applicationSteps: r.program.applicationSteps, editorial: r.program.editorial, contentHash: r.contentHash, sourceUrl: inp.page.url },
        diffs: [], evidence: [{ url: inp.page.url, contentHash: r.contentHash }], anomalies: [],
        summary: blocking.length ? `${blocking.length} validation problem(s): ${blocking[0].message}` : "Extracted; review values against the source",
      });
      return { status: "extracted", item, costMicroUsd: cost };
    },

    async applyItem(itemId, actorId) {
      const catalog = needCatalog();
      const item = await store.getItem(itemId);
      if (!item) throw new IngestionError("NOT_FOUND", `review item ${itemId} not found`);
      if (item.status !== "approved" && item.status !== "edited") throw new IngestionError("NOT_REVIEWED", "item must be approved or edited before it is applied");
      const editionId = item.subject.id;
      const facts = (item.proposed as { facts?: ExtractedFacts } | null)?.facts;
      const sourceUrl = (item.proposed as { sourceUrl?: string } | null)?.sourceUrl ?? "https://www.universityadmissions.se";
      if (!editionId || !facts) throw new IngestionError("INVALID", "item has no target edition or facts to apply");
      const cur = await catalog.getEdition(editionId);
      if (!cur) throw new IngestionError("NOT_FOUND", `edition ${editionId} not found`);
      const patch = factsToEditionPatch(facts, sourceUrl, item.status === "edited" ? now() : undefined);
      // draft stays draft: writing values never publishes
      return catalog.upsertEdition({ ...cur.edition, ...patch, reviewStatus: "in_review" } as ProgramEdition, actorId);
    },

    async publishReviewed(editionId, actorId) {
      if (!actorId) throw new IngestionError("INVALID", "publish requires a human actor");
      const catalog = needCatalog();
      const mine = (await store.listItems()).filter((i) => i.subject.id === editionId);
      const pending = mine.filter((i) => i.status === "pending");
      if (pending.length) throw new IngestionError("NOT_REVIEWED", `${pending.length} review item(s) still pending for this edition`);
      if (!mine.some((i) => i.status === "approved" || i.status === "edited")) throw new IngestionError("NOT_REVIEWED", "no approved review item for this edition");
      return catalog.publishEdition(editionId, actorId);
    },
  };
}
