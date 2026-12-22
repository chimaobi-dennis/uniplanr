/** Storage key convention carrying projectId and the AI flag (until document_file has columns for them). */
export function fileKey(userId: string, fileId: string, projectId: string | null, ai: boolean): string {
  return `${userId}/${projectId ?? "-"}/${ai ? "a" : "h"}-${fileId}`;
}
export function parseFileKey(key: string): { projectId: string | null; ai: boolean } {
  const m = /^[^/]+\/([^/]+)\/([ah])-[^/]+$/.exec(key);
  return m ? { projectId: m[1] === "-" ? null : m[1]!, ai: m[2] === "a" } : { projectId: null, ai: false };
}

