import { DecisionsPanel } from "../../../_components/decisions-panel";
import { isSelectionLocked } from "../../../_lib/decisions";
import { loadPlan, roundDeadline } from "../../../_lib/load-plan";

export const metadata = { title: "Results and ranking · Uniplanr" };

export default async function DecisionsPage({ params }: PageProps<"/plan/[id]/decisions">) {
  const { id } = await params;
  const { guide, editions, now } = await loadPlan(id, `/plan/${id}/decisions`);
  const rd = roundDeadline(editions);
  const locked = isSelectionLocked(guide, rd, now);
  const rows = [...guide.programs].sort((a, b) => a.rank - b.rank).map((p) => {
    const v = editions.get(p.programEditionId);
    return { id: p.programEditionId, name: v?.program.name ?? p.programEditionId, university: v?.university.name ?? "", rank: p.rank, outcome: p.outcome, accepted: p.accepted };
  });
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">Results and ranking</h1>
      <DecisionsPanel guideId={id} rows={rows} locked={locked} lockReason={`Your ranking is locked: the round deadline${rd ? ` (${rd.slice(0, 10)})` : ""} has passed.`} />
    </div>
  );
}
