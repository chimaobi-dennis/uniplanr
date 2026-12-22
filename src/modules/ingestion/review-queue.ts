import { diffFacts } from "./diff";
import type { IngestionRepository, ReviewItem, ReviewKind } from "./repository";
import type { Edition, ExtractedFacts, FactKey } from "./types";

export class ReviewError extends Error {}

export interface ReviewQueueDeps {
  repo: IngestionRepository;
  now?: () => Date;
  newId?: () => string;
}

export class ReviewQueue {
  private n = 0;
  constructor(private d: ReviewQueueDeps) {}
  private now() { return (this.d.now?.() ?? new Date()).toISOString(); }
  private id() { return this.d.newId?.() ?? `ri_${++this.n}`; }

  async create(input: Partial<ReviewItem> & { kind: ReviewKind }): Promise<ReviewItem> {
    const item: ReviewItem = {
      id: this.id(), programId: null, editionId: null, proposed: {}, diffs: [], anomalies: [], issues: [], evidence: [], summary: "",
      status: "pending", decidedBy: null, decidedAt: null, rejectReason: null, createdAt: this.now(),
      ...input,
    };
    await this.d.repo.saveItem(item);
    return item;
  }

  list(f?: Parameters<IngestionRepository["listItems"]>[0]) { return this.d.repo.listItems(f); }

  private async pending(id: string): Promise<ReviewItem> {
    const i = await this.d.repo.getItem(id);
    if (!i) throw new ReviewError(`review item ${id} not found`);
    if (i.status !== "pending") throw new ReviewError(`review item ${id} already ${i.status}`);
    return i;
  }

  private async apply(i: ReviewItem, patch: Partial<ExtractedFacts>, status: "extracted" | "edited") {
    if (!i.editionId) return;
    const ed = await this.d.repo.getEdition(i.editionId);
    if (!ed) throw new ReviewError(`edition ${i.editionId} not found`);
    for (const k of Object.keys(patch) as FactKey[]) {
      const f = patch[k];
      if (f) (ed.facts as Record<FactKey, unknown>)[k] = { ...f, status };
    }
    if (ed.reviewStatus === "draft") ed.reviewStatus = "in_review";
    await this.d.repo.saveEdition(ed);
  }

  async accept(id: string, actor: string): Promise<ReviewItem> {
    const i = await this.pending(id);
    if (i.issues.some((x) => x.severity === "error")) throw new ReviewError("item has validation errors: edit them or reject");
    await this.apply(i, i.proposed, "extracted");
    return this.close(i, "accepted", actor);
  }

  async edit(id: string, patch: Partial<ExtractedFacts>, actor: string): Promise<ReviewItem> {
    const i = await this.pending(id);
    await this.apply(i, patch, "edited");
    i.issues = [];
    return this.close(i, "edited", actor);
  }

  async reject(id: string, reason: string, actor: string): Promise<ReviewItem> {
    const i = await this.pending(id);
    if (!reason.trim()) throw new ReviewError("a reject reason is required");
    i.rejectReason = reason;
    return this.close(i, "rejected", actor);
  }

  /** Bulk accept: only expected changes. Anomalies, errors and non-diff kinds are refused, never silently skipped. */
  async bulkAccept(ids: string[], actor: string): Promise<{ accepted: string[]; refused: { id: string; reason: string }[] }> {
    const accepted: string[] = [];
    const refused: { id: string; reason: string }[] = [];
    for (const id of ids) {
      const i = await this.d.repo.getItem(id);
      if (!i || i.status !== "pending") { refused.push({ id, reason: "not pending" }); continue; }
      if (i.kind !== "diff") { refused.push({ id, reason: `kind ${i.kind} cannot be bulk-accepted` }); continue; }
      if (i.anomalies.length) { refused.push({ id, reason: `anomaly: ${i.anomalies[0].kind}` }); continue; }
      if (i.issues.some((x) => x.severity === "error")) { refused.push({ id, reason: "validation error" }); continue; }
      await this.accept(id, actor);
      accepted.push(id);
    }
    return { accepted, refused };
  }

  private async close(i: ReviewItem, status: ReviewItem["status"], actor: string) {
    i.status = status;
    i.decidedBy = actor;
    i.decidedAt = this.now();
    await this.d.repo.saveItem(i);
    return i;
  }

  /**
   * Publish a reviewed edition. Never automatic: requires an actor, no pending items,
   * no needs-verification time-sensitive fields, and an edition already in review.
   */
  async publish(editionId: string, actor: string): Promise<Edition> {
    if (!actor) throw new ReviewError("publish requires a human actor");
    const ed = await this.d.repo.getEdition(editionId);
    if (!ed) throw new ReviewError("edition not found");
    if (ed.reviewStatus === "published") throw new ReviewError("already published");
    if (ed.reviewStatus !== "in_review") throw new ReviewError("edition must be reviewed (in_review) before publish");
    const pending = await this.d.repo.listItems({ editionId, status: "pending" });
    if (pending.length) throw new ReviewError(`${pending.length} review item(s) still pending`);
    const stale = (Object.keys(ed.facts) as FactKey[]).filter((k) => ed.facts[k].status === "needs_verification");
    if (stale.length) throw new ReviewError(`fields need verification: ${stale.join(", ")}`);

    const prev = ed.clonedFromEditionId ? await this.d.repo.getEdition(ed.clonedFromEditionId) : null;
    const changed = prev ? diffFacts(prev.facts, ed.facts).map((d) => d.field as string) : (Object.keys(ed.facts) as FactKey[]).filter((k) => ed.facts[k].value != null);
    if (prev && prev.programCode !== ed.programCode) changed.unshift("programCode");

    ed.reviewStatus = "published";
    ed.status = "open";
    ed.verifiedAt = this.now();
    await this.d.repo.saveEdition(ed);

    const prog = await this.d.repo.getProgram(ed.programId);
    if (prog && !prog.codeHistory.some((h) => h.code === ed.programCode && h.admissionPeriod === ed.admissionPeriod)) {
      prog.codeHistory.push({ code: ed.programCode, admissionPeriod: ed.admissionPeriod });
      await this.d.repo.savePrograms(prog);
    }
    await this.d.repo.emit({ type: "edition.published", editionId, programId: ed.programId, changedFields: changed, at: this.now() });
    return ed;
  }
}

/** Turn roll-forward rows into queue items (one per row; nothing auto-applied). */
import type { RollForwardRow } from "./rollforward";
export async function enqueueRollForward(q: ReviewQueue, rows: RollForwardRow[], editionIdFor: (row: RollForwardRow) => string | null): Promise<ReviewItem[]> {
  const out: ReviewItem[] = [];
  for (const r of rows) {
    const kind: ReviewKind = r.kind === "matched" ? "diff" : r.kind === "ambiguous" ? "match_ambiguous" : r.kind === "new_program" ? "new" : "discontinued";
    out.push(
      await q.create({
        kind,
        programId: r.programId,
        editionId: editionIdFor(r),
        diffs: r.diffs,
        anomalies: r.anomalies,
        evidence: r.match?.evidence ?? [],
        summary: r.summary,
      }),
    );
  }
  return out;
}
