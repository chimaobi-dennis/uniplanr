import { getIngestion } from "@/modules/ingestion";
import { selectBulkAccept, selectBulkAcceptNew } from "../catalog/_lib/rollforward";

/**
 * What a bulk accept would take, worked out the same way by the confirmation screen (to show the number) and by the action (to do it).
 * The action compares its own count with the one that was confirmed, so a queue that changed in between is not swept in unseen.
 */
export const BULK_ACCEPT_LIMIT = 200;
export const BULK_ACCEPT_NEW_LIMIT = 1000;

export async function previewBulkAccept(jobId?: string) {
  const { items } = await getIngestion().listReviewItems({ jobId: jobId || undefined, status: "pending" }, { limit: BULK_ACCEPT_LIMIT });
  return selectBulkAccept(items);
}
export async function previewBulkAcceptNew(jobId?: string) {
  const { items } = await getIngestion().listReviewItems({ jobId: jobId || undefined, status: "pending", kind: "new_edition" }, { limit: BULK_ACCEPT_NEW_LIMIT });
  return selectBulkAcceptNew(items);
}
