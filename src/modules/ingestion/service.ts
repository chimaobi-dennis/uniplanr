import type { AnomalyFlag, IngestionJob, Page, PageRequest, ReviewItem as ContractReviewItem } from "@/contracts";
import type { IngestionApi } from "./api";
import { datesShiftedOneYear, type FieldDiff } from "./diff";
import { matchListingToProgram, type Listing } from "./matching";
import { parseListing } from "./portal/parse-listing";
import { parseSiTableText, type SiRow } from "./pdf/si-table";
import { previewCost, rollForward, type CostPreview, type RollForwardRow } from "./rollforward";
import { matchSiRows, type CatalogueEdition, type SiMatch } from "./si-match";
import type { Edition, ExtractedFacts, Program } from "./types";

export class IngestionError extends Error {
  constructor(public code: "BUDGET_EXCEEDED" | "NOT_FOUND" | "INVALID" | "ALREADY_DECIDED", message: string) {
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
  rejectReason(itemId: string): string | null;
}

const toFlags = (kinds: string[]): AnomalyFlag[] => kinds as AnomalyFlag[];

function toContractDiffs(diffs: FieldDiff[]): ContractReviewItem["diffs"] {
  return diffs.map((d) => ({
    path: d.field,
    before: d.before,
    after: d.after,
    expected: (d.field === "deadlines" || d.field === "startDate" || d.field === "endDate") && datesShiftedOneYear(d.before, d.after),
  }));
}

export function createIngestionService(deps: { now?: () => Date } = {}): IngestionService {
  const jobs = new Map<string, IngestionJob>();
  const items = new Map<string, ContractReviewItem>();
  const reasons = new Map<string, string>();
  const now = () => (deps.now?.() ?? new Date()).toISOString();
  let seq = 0;
  const nid = (p: string) => `${p}_${++seq}`;

  function newJob(source: Source, estimate: number, status: IngestionJob["status"], counts: IngestionJob["counts"]): IngestionJob {
    const job: IngestionJob = {
      id: nid("job"), kind: source.kind, sourceUrl: source.url, admissionPeriodId: source.admissionPeriodId, status, counts,
      estimatedCostMicroUsd: estimate, costCapMicroUsd: source.costCapMicroUsd, startedAt: now(),
    };
    jobs.set(job.id, job);
    return job;
  }
  function put(i: Omit<ContractReviewItem, "id" | "status">): ContractReviewItem {
    const item = { ...i, id: nid("ri"), status: "pending" as const } as ContractReviewItem;
    items.set(item.id, item);
    return item;
  }
  function refuseOverCap(estimate: number, cap?: number) {
    if (cap != null && estimate > cap) throw new IngestionError("BUDGET_EXCEEDED", `estimate ${estimate} micro-USD exceeds cap ${cap}`);
  }
  function itemFromRow(jobId: string, r: RollForwardRow): ContractReviewItem {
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
      jobId, kind: "edition_diff", subject: { type: "program_edition", id: r.prevEditionId ?? undefined, label },
      proposed: { programCode: r.listing?.programCode, bulkAcceptable: r.bulkAcceptable }, diffs: toContractDiffs(r.diffs),
      evidence: [], anomalies: toFlags(r.anomalies.map((a) => a.kind)), summary: r.summary,
    });
  }

  const decide = (id: string, status: "approved" | "rejected" | "edited", actorId: string, patch: Partial<ContractReviewItem> = {}) => {
    const i = items.get(id);
    if (!i) throw new IngestionError("NOT_FOUND", `review item ${id} not found`);
    if (i.status !== "pending") throw new IngestionError("ALREADY_DECIDED", `review item ${id} already ${i.status}`);
    const n = { ...i, ...patch, status, decidedBy: actorId, decidedAt: now() } as ContractReviewItem;
    items.set(id, n);
    return n;
  };

  return {
    async startIngestion(source) {
      if (source.kind === "portal_listing" || source.kind === "manual_html") {
        if (!source.content) return newJob(source, 0, "queued", {});
        const parsed = parseListing(source.content);
        const estimate = parsed.programs.length * COST_MICRO.perListingRow;
        refuseOverCap(estimate, source.costCapMicroUsd);
        const job = newJob(source, estimate, "needs_review", { fetched: parsed.totalCards, extracted: parsed.programs.length, queued: parsed.programs.length, failed: parsed.skipped.length });
        for (const p of parsed.programs) put({ jobId: job.id, kind: "new_edition", subject: { type: "program_edition", label: p.name }, proposed: p, diffs: [], evidence: [], anomalies: [], summary: `${p.university}, ${p.programCode}` });
        return job;
      }
      if (source.kind === "si_pdf") {
        if (!source.content) return newJob(source, 0, "queued", {});
        const rows = parseSiTableText(source.content);
        const job = newJob(source, 0, "needs_review", { fetched: 1, extracted: rows.rows.length, queued: rows.rows.length + rows.unparsedLines.length });
        for (const r of rows.rows) put({ jobId: job.id, kind: "si_row", subject: { type: "program", label: r.programName }, proposed: r, diffs: [], evidence: [], anomalies: [], summary: `${r.university}${r.programCode ? ", " + r.programCode : ""}` });
        for (const u of rows.unparsedLines) put({ jobId: job.id, kind: "si_row", subject: { type: "program", label: "unreadable line" }, proposed: { unparsed: u.text, page: u.page }, diffs: [], evidence: [], anomalies: [], summary: "Could not parse; review manually" });
        return job;
      }
      // csv, university_page: queued for the fetch/extract worker
      return newJob(source, 0, "queued", {});
    },
    async getJob(id) { return jobs.get(id) ?? null; },
    async listJobs() {
      const list = [...jobs.values()];
      const byStatus: Record<string, number> = {};
      for (const j of list) byStatus[j.status] = (byStatus[j.status] ?? 0) + 1;
      return { jobs: list, totals: { count: list.length, byStatus, estimatedCostMicroUsd: list.reduce((s, j) => s + (j.estimatedCostMicroUsd ?? 0), 0) } };
    },
    async listReviewItems(f, page?: Partial<PageRequest>): Promise<Page<ContractReviewItem>> {
      const all = [...items.values()].filter((i) => (!f?.jobId || i.jobId === f.jobId) && (!f?.status || i.status === f.status) && (!f?.kind || i.kind === f.kind));
      const start = page?.cursor ? Number(page.cursor) : 0;
      const limit = page?.limit ?? 50;
      const slice = all.slice(start, start + limit);
      return { items: slice, nextCursor: start + limit < all.length ? String(start + limit) : null };
    },
    // approve never publishes: publishing is a separate human action in catalog.publishEdition
    async approve(id, actorId) { return decide(id, "approved", actorId); },
    async reject(id, actorId, reason) {
      if (!reason?.trim()) throw new IngestionError("INVALID", "a reject reason is required");
      reasons.set(id, reason);
      return decide(id, "rejected", actorId);
    },
    async edit(id, proposed, actorId) { return decide(id, "edited", actorId, { proposed }); },
    async scheduleRefresh() {},
    rejectReason: (id) => reasons.get(id) ?? null,

    async prepareNextIntake(inp) {
      const preview = previewCost({
        prevEditions: inp.prevEditions.map((e) => ({ id: e.id, contentHash: e.sourceUrls.find((s) => s.contentHash)?.contentHash ?? null })),
        newHashes: inp.newHashes ?? {}, ambiguousExpected: 0, capUsd: (inp.costCapMicroUsd ?? Number.MAX_SAFE_INTEGER) / MICRO,
      });
      const estimateMicro = Math.round(preview.estimateUsd * MICRO);
      refuseOverCap(estimateMicro, inp.costCapMicroUsd);
      const rows = await rollForward({ programs: inp.programs, prevEditions: inp.prevEditions, listings: inp.listings, newFacts: inp.newFacts });
      const job = newJob({ kind: "portal_listing", admissionPeriodId: inp.admissionPeriodId, costCapMicroUsd: inp.costCapMicroUsd }, estimateMicro, "needs_review", {
        fetched: inp.listings.length, matched: rows.filter((r) => r.kind === "matched").length, queued: rows.length,
      });
      return { job, items: rows.map((r) => itemFromRow(job.id, r)), preview };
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
  };
}
