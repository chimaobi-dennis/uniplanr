import type { DocumentTarget } from "@/contracts";

/** URL helpers other surfaces (plan step buttons, chat hand-off) use to open the writing space. */
export function documentStartHref(target: DocumentTarget, docType: string, promptId?: string): string {
  const q = new URLSearchParams({ target: `${target.type}:${target.id}`, type: docType });
  if (promptId) q.set("prompt", promptId);
  return `/documents/start?${q.toString()}`;
}
export function documentHref(projectId: string): string { return `/documents/${projectId}`; }
export function parseTargetParam(v: string | undefined): DocumentTarget | null {
  const [type, ...rest] = (v ?? "").split(":"); const id = rest.join(":");
  if (!id || (type !== "program_edition" && type !== "scholarship_edition")) return null;
  return { type, id };
}
