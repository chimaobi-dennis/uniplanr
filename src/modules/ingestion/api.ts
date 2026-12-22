import type { IngestionJob, Page, PageRequest, ReviewItem } from "@/contracts";
export interface IngestionApi {
  startIngestion(source: { kind: IngestionJob["kind"]; url?: string; admissionPeriodId?: string; content?: string; costCapMicroUsd?: number }, actorId: string): Promise<IngestionJob>;
  getJob(id: string): Promise<IngestionJob | null>;
  /** Every run, with totals (the admin Ingestion page lists the recent ones). */
  listJobs(): Promise<{ jobs: IngestionJob[] }>;
  listReviewItems(filter?: { jobId?: string; status?: ReviewItem["status"]; kind?: ReviewItem["kind"] }, page?: Partial<PageRequest>): Promise<Page<ReviewItem>>;
  approve(itemId: string, actorId: string): Promise<ReviewItem>;
  reject(itemId: string, actorId: string, reason: string): Promise<ReviewItem>;
  edit(itemId: string, proposed: unknown, actorId: string): Promise<ReviewItem>;
  /** Publishes every reviewed draft that is safe to publish; the rest are listed with the reason. A manager action: the caller checks the permission and audits it. */
  publishAllReviewed?(actorId: string): Promise<{ published: string[]; skipped: { editionId: string; label: string; reason: string }[] }>;
  scheduleRefresh(opts: { admissionPeriodId?: string; universityId?: string }): Promise<void>;
}
