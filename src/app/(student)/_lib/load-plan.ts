import { notFound, redirect } from "next/navigation";
import type { Guide, ProgramEditionView, Step } from "@/contracts";
import { loadEditions, loadStudent, type StudentContext } from "./context";
import { hasAcceptedOffer, trackLock } from "./plan";
import { documentHref, documentStartHref, type ChecklistItem } from "@/modules/documents";
import type { DocRow } from "../_components/step-view";

export async function loadPlan(id: string, next: string): Promise<StudentContext & { guide: Guide; editions: Map<string, ProgramEditionView>; now: string }> {
  const ctx = await loadStudent(next);
  if (!ctx.guide) redirect("/start");
  if (ctx.guide.id !== id) notFound();
  return { ...ctx, guide: ctx.guide, editions: await loadEditions(ctx.guide), now: new Date().toISOString() };
}

export function trackViews(ctx: { guide: Guide; entitlements: StudentContext["entitlements"] }) {
  return [...ctx.guide.tracks].sort((a, b) => a.order - b.order).map((t) => {
    const l = trackLock(t, ctx.guide, ctx.entitlements);
    return { key: t.key, name: t.name, locked: l.locked, lockMessage: l.locked ? l.message : undefined, upgradeHref: l.locked && l.upgrade ? "/pricing?from=scholarships" : undefined };
  });
}

export const roundDeadline = (editions: Map<string, ProgramEditionView>): string | undefined =>
  [...editions.values()].map((v) => v.edition.deadlines.application?.at).filter((x): x is string => !!x).sort()[0];

/** Document rows for checklist blocks that read from the target edition. */
export function docRowsFor(step: Step, editions: Map<string, ProgramEditionView>, checklist: ChecklistItem[] = []): Record<string, DocRow[]> {
  const out: Record<string, DocRow[]> = {};
  const edId = step.context.programEditionId;
  const view = edId ? editions.get(edId) : undefined;
  for (const b of step.blocks) {
    if (b.type !== "documentChecklist" || !b.fromTarget || !view) continue;
    out[b.id] = view.edition.requirements.documents.map((d) => ({
      documentType: d.type, label: d.type.replace(/_/g, " "), required: d.required, wordLimit: d.wordLimit, pageLimit: d.pageLimit, note: d.instructions,
      writeWithUniplanr: d.aiAssistance !== "forbidden", aiNote: d.aiAssistance === "forbidden" ? "This university does not allow AI assistance for this document." : d.aiAssistance === "restricted" ? d.aiAssistanceNote ?? "AI help is restricted for this document." : undefined,
      ...(() => { const c = checklist.find((x) => x.type === d.type); return { status: c?.status, href: d.aiAssistance === "forbidden" ? undefined : c?.projectId ? documentHref(c.projectId) : documentStartHref({ type: "program_edition", id: edId! }, d.type) }; })(),
    }));
  }
  return out;
}
export { hasAcceptedOffer };
