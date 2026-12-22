import type { IngestionJob, ReviewItem as ContractReviewItem } from "@/contracts";

export type StoredItem = ContractReviewItem & { note?: string | null };

export interface ItemFilter { jobId?: string; status?: ContractReviewItem["status"]; kind?: ContractReviewItem["kind"] }

/** Persistence port for jobs and review items. */
export interface IngestionStore {
  putJob(j: IngestionJob): Promise<void>;
  getJob(id: string): Promise<IngestionJob | null>;
  listJobs(): Promise<IngestionJob[]>;
  putItem(i: StoredItem): Promise<void>;
  getItem(id: string): Promise<StoredItem | null>;
  listItems(f?: ItemFilter): Promise<StoredItem[]>;
}

export class InMemoryStore implements IngestionStore {
  private jobs = new Map<string, IngestionJob>();
  private items = new Map<string, StoredItem>();
  async putJob(j: IngestionJob) { this.jobs.set(j.id, structuredClone(j)); }
  async getJob(id: string) { const j = this.jobs.get(id); return j ? structuredClone(j) : null; }
  async listJobs() { return [...this.jobs.values()].map((j) => structuredClone(j)); }
  async putItem(i: StoredItem) { this.items.set(i.id, structuredClone(i)); }
  async getItem(id: string) { const i = this.items.get(id); return i ? structuredClone(i) : null; }
  async listItems(f: ItemFilter = {}) {
    return [...this.items.values()].filter((i) => (!f.jobId || i.jobId === f.jobId) && (!f.status || i.status === f.status) && (!f.kind || i.kind === f.kind)).map((i) => structuredClone(i));
  }
}

// ---------- Prisma-backed store ----------

/** The slice of the generated Prisma client we use (structural, so tests can pass a fake). */
export interface PrismaLike {
  ingestionJob: {
    upsert(a: { where: { id: string }; create: Record<string, unknown>; update: Record<string, unknown> }): Promise<unknown>;
    findUnique(a: { where: { id: string } }): Promise<Record<string, unknown> | null>;
    findMany(a?: Record<string, unknown>): Promise<Record<string, unknown>[]>;
  };
  ingestionReviewItem: {
    upsert(a: { where: { id: string }; create: Record<string, unknown>; update: Record<string, unknown> }): Promise<unknown>;
    findUnique(a: { where: { id: string } }): Promise<Record<string, unknown> | null>;
    findMany(a?: Record<string, unknown>): Promise<Record<string, unknown>[]>;
  };
}

const KIND_TO_DB: Record<string, string> = {
  new_edition: "new", match_or_create: "match_ambiguous", edition_diff: "diff", discontinued: "discontinued",
  link_broken: "link_unmatched", source_changed: "stale", step_override: "step_override", si_row: "link_unmatched", scholarship_draft: "new",
};
const STATUS_TO_DB: Record<string, string> = { pending: "pending", approved: "accepted", edited: "edited", rejected: "rejected" };
const STATUS_FROM_DB: Record<string, StoredItem["status"]> = { pending: "pending", accepted: "approved", edited: "edited", rejected: "rejected" };
const JOB_TO_DB: Record<string, string> = { queued: "queued", running: "running", needs_review: "running", done: "succeeded", failed: "failed" };
const isUuid = (s: string | undefined | null) => !!s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const big = (n: number | undefined) => (n == null ? null : BigInt(Math.round(n)));
const date = (s: string | undefined) => (s ? new Date(s) : null);

/**
 * Lossless round-trip: the contract item (kind, subject, diffs, summary, proposed) is stored inside `proposed.__item`
 * because the DB enum is coarser than the contract's kinds.
 */
export class PrismaStore implements IngestionStore {
  constructor(private db: PrismaLike) {}

  async putJob(j: IngestionJob) {
    const data = {
      kind: j.kind, status: JOB_TO_DB[j.status] ?? "queued",
      params: { sourceUrl: j.sourceUrl ?? null, admissionPeriodId: j.admissionPeriodId ?? null },
      stats: { counts: j.counts ?? {}, contractStatus: j.status, notes: j.notes ?? [] },
      costEstimateMicros: big(j.estimatedCostMicroUsd), budgetCapMicros: big(j.costCapMicroUsd),
      startedAt: date(j.startedAt), finishedAt: date(j.finishedAt),
    };
    await this.db.ingestionJob.upsert({ where: { id: j.id }, create: { id: j.id, ...data }, update: data });
  }
  private jobFrom(r: Record<string, unknown>): IngestionJob {
    const stats = (r.stats ?? {}) as { counts?: IngestionJob["counts"]; contractStatus?: IngestionJob["status"]; notes?: string[] };
    const params = (r.params ?? {}) as { sourceUrl?: string | null; admissionPeriodId?: string | null };
    return {
      id: String(r.id), kind: r.kind as IngestionJob["kind"], status: stats.contractStatus ?? "queued", counts: stats.counts ?? {}, ...(stats.notes?.length ? { notes: stats.notes } : {}),
      sourceUrl: params.sourceUrl ?? undefined, admissionPeriodId: params.admissionPeriodId ?? undefined,
      estimatedCostMicroUsd: r.costEstimateMicros != null ? Number(r.costEstimateMicros) : undefined,
      costCapMicroUsd: r.budgetCapMicros != null ? Number(r.budgetCapMicros) : undefined,
      startedAt: r.startedAt instanceof Date ? r.startedAt.toISOString() : undefined,
      finishedAt: r.finishedAt instanceof Date ? r.finishedAt.toISOString() : undefined,
    };
  }
  async getJob(id: string) { if (!isUuid(id)) return null; const r = await this.db.ingestionJob.findUnique({ where: { id } }); return r ? this.jobFrom(r) : null; }
  async listJobs() { return (await this.db.ingestionJob.findMany({ orderBy: { createdAt: "asc" } })).map((r) => this.jobFrom(r)); }

  async putItem(i: StoredItem) {
    const { note, ...item } = i;
    const data = {
      jobId: isUuid(i.jobId) ? i.jobId : null, kind: KIND_TO_DB[i.kind] ?? "new", status: STATUS_TO_DB[i.status],
      programId: i.subject.type === "program" && isUuid(i.subject.id) ? i.subject.id : null,
      editionId: i.subject.type === "program_edition" && isUuid(i.subject.id) ? i.subject.id : null,
      proposed: { __item: item }, evidence: i.evidence as unknown, anomalies: i.anomalies as string[],
      decidedBy: isUuid(i.decidedBy) ? i.decidedBy : null, decidedAt: date(i.decidedAt), decisionNote: note ?? null,
    };
    await this.db.ingestionReviewItem.upsert({ where: { id: i.id }, create: { id: i.id, ...data }, update: data });
  }
  private itemFrom(r: Record<string, unknown>): StoredItem {
    const item = ((r.proposed ?? {}) as { __item: StoredItem }).__item;
    return { ...item, id: String(r.id), status: STATUS_FROM_DB[String(r.status)] ?? "pending", note: (r.decisionNote as string | null) ?? null };
  }
  async getItem(id: string) { if (!isUuid(id)) return null; const r = await this.db.ingestionReviewItem.findUnique({ where: { id } }); return r ? this.itemFrom(r) : null; }
  async listItems(f: ItemFilter = {}) {
    const where: Record<string, unknown> = {};
    if (f.jobId) where.jobId = f.jobId;
    if (f.status) where.status = STATUS_TO_DB[f.status];
    const rows = await this.db.ingestionReviewItem.findMany({ where, orderBy: { createdAt: "asc" } });
    // contract kind is finer than the DB enum, so filter on it after the read
    return rows.map((r) => this.itemFrom(r)).filter((i) => !f.kind || i.kind === f.kind);
  }
}
