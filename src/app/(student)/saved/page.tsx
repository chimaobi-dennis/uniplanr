import { Bookmark } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { getCatalog } from "@/modules/catalog";
import { SavedList } from "../_components/saved-list";
import { loadStudent } from "../_lib/context";
import { savedEditions } from "../_lib/store";

export const metadata = { title: "Saved programmes · Uniplanr" };

export default async function SavedPage() {
  const { userId } = await loadStudent("/saved");
  const views = (await Promise.all(savedEditions(userId).map((id) => getCatalog().getEdition(id)))).filter((v) => !!v);
  const rows = views.map((v) => ({ id: v.edition.id, name: v.program.name, university: v.university.name, deadline: v.edition.deadlines.application?.at.slice(0, 10) }));
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">Saved programmes</h1>
      {rows.length === 0 ? <EmptyState icon={<Bookmark />} title="Nothing saved yet" body="Save programmes while you browse and they will wait here." action={<ButtonLink href="/programs">Browse programmes</ButtonLink>} /> : <SavedList rows={rows} />}
    </div>
  );
}
