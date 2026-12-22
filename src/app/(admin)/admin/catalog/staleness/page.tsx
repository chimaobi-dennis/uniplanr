import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../_lib/permissions";
import { listEditionViews } from "../_lib/repo";
import { stalenessBoard } from "../_lib/staleness";
import Link from "next/link";
import { PageHeader, Table } from "../_components/ui";

export default async function StalenessPage() {
  await connection(); // staff-only, per request: never prerendered at build
  await guardPage(P.catalogRead);
  const views = await listEditionViews();
  const rows = stalenessBoard(views.map((v) => v.edition), new Date());
  return (
    <main className="mx-auto max-w-5xl p-4">
      <PageHeader title="Staleness board" sub="Unverified editions, fields near a deadline, broken portal links." />
      <Table head={["Edition", "Days to deadline", "Why"]}>
        {rows.map((r) => { const v = views.find((x) => x.edition.id === r.editionId)!; return (
          <tr key={r.editionId}><td className="px-2 py-2"><Link className="underline" href={`/admin/catalog/editions/${r.editionId}`}>{v.program.name} · {v.edition.programCode}</Link></td><td className="px-2 py-2">{r.daysToDeadline ?? "-"}</td><td className="px-2 py-2">{r.reasons.join("; ")}</td></tr>); })}
      </Table>
      {rows.length === 0 && <p className="mt-3 text-sm text-neutral-600">Everything is fresh.</p>}
    </main>
  );
}
