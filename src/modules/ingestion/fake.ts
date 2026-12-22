import type { IngestionJob, ReviewItem } from "@/contracts";
import type { IngestionApi } from "./api";

export function createIngestionFake(): IngestionApi {
  const jobs = new Map<string, IngestionJob>();
  const items = new Map<string, ReviewItem>();
  return {
    async startIngestion(source) {
      const id = `job_${jobs.size + 1}`;
      const job: IngestionJob = { id, kind: source.kind, sourceUrl: source.url, status: "needs_review", counts: { fetched: 1, extracted: 1, queued: 1 } };
      jobs.set(id, job);
      items.set(`${id}_r1`, { id: `${id}_r1`, jobId: id, kind: "new_edition", subject: { type: "program_edition", label: "Synthetic programme" }, proposed: {}, diffs: [], evidence: [], anomalies: [], status: "pending" });
      return job;
    },
    async getJob(id) { return jobs.get(id) ?? null; },
    async listJobs() { return { jobs: [...jobs.values()] }; },
    async listReviewItems(f) {
      const list = [...items.values()].filter((i) => (!f?.jobId || i.jobId === f.jobId) && (!f?.status || i.status === f.status) && (!f?.kind || i.kind === f.kind));
      return { items: list, nextCursor: null };
    },
    async approve(id, actorId) { const i = items.get(id)!; const n = { ...i, status: "approved" as const, decidedBy: actorId, decidedAt: new Date().toISOString() }; items.set(id, n); return n; },
    async reject(id, actorId) { const i = items.get(id)!; const n = { ...i, status: "rejected" as const, decidedBy: actorId, decidedAt: new Date().toISOString() }; items.set(id, n); return n; },
    async edit(id, proposed, actorId) { const i = items.get(id)!; const n = { ...i, proposed, status: "edited" as const, decidedBy: actorId, decidedAt: new Date().toISOString() }; items.set(id, n); return n; },
    async scheduleRefresh() {},
  };
}
