import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { newId } from "../catalog/_lib/run";
import { P } from "../catalog/_lib/permissions";
import { listScholarships } from "../catalog/_lib/repo";
import { findDuplicateSchemes, isExpired } from "../catalog/_lib/scholarships";
import Link from "next/link";
import { Badge, Flash, PageHeader, Table, btn, btnPrimary, sp1, type SP } from "../catalog/_components/ui";

export default async function ScholarshipsPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.scholarshipsEdit), searchParams]);
  const list = await listScholarships();
  const dups = findDuplicateSchemes(list.map((l) => ({ id: l.scholarship.id, name: l.scholarship.name })));
  const now = new Date();
  return (
    <main className="mx-auto max-w-5xl p-4">
      <PageHeader title="Scholarships" actions={<><Link className={btn} href="/admin/scholarships/si">SI cycle wizard</Link><Link className={btnPrimary} href={`/admin/scholarships/${newId("new")}`}>New scholarship</Link></>} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Table head={["Scheme", "Funder", "Cycle", "Review", "Application", "Expiry"]}>
        {list.flatMap((l) => l.editions.map((e) => (
          <tr key={e.id}><td className="px-2 py-2"><Link className="underline" href={`/admin/scholarships/${e.id}`}>{l.scholarship.name}</Link></td><td className="px-2 py-2">{l.scholarship.funder}</td><td className="px-2 py-2">{e.cycle}</td>
            <td className="px-2 py-2"><Badge tone={e.reviewStatus === "published" ? "good" : "warn"}>{e.reviewStatus}</Badge></td><td className="px-2 py-2">{e.requirements.applicationMode}</td>
            <td className="px-2 py-2">{isExpired(e, now) ? <Badge tone="bad">expired</Badge> : "-"}</td></tr>)))}
      </Table>
      {list.length === 0 && <p className="mt-3 text-sm text-neutral-600">No scholarships yet. Create one or run the SI cycle wizard.</p>}
      {dups.length > 0 && <p className="mt-4 text-sm">Possible duplicates: {dups.map(([a, b]) => `${a.name} / ${b.name}`).join("; ")}</p>}
    </main>
  );
}
