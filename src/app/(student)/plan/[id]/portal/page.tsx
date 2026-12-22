import { checklistItems, DEFAULT_PORTAL_PROGRAMME_LIMIT } from "@/app/go/_lib/handoff";
import { PortalChecklist } from "../../../_components/portal-checklist";
import { loadPlan } from "../../../_lib/load-plan";
import { clickedEditions, confirmedEditions } from "../../../_lib/store";

export const metadata = { title: "Portal checklist · Uniplanr" };

export default async function PortalChecklistPage({ params }: PageProps<"/plan/[id]/portal">) {
  const { id } = await params;
  const { guide, editions, userId } = await loadPlan(id, `/plan/${id}/portal`);
  const ordered = [...guide.programs].sort((a, b) => a.rank - b.rank).map((p) => editions.get(p.programEditionId)).filter((v) => !!v);
  const items = checklistItems(ordered, await clickedEditions(userId), await confirmedEditions(userId));
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">Add your programmes on the portal</h1>
      <p className="text-sm text-muted">Each link adds one programme to your basket on the official portal. Come back and confirm each one.</p>
      <PortalChecklist items={items} limit={DEFAULT_PORTAL_PROGRAMME_LIMIT} />
    </div>
  );
}
