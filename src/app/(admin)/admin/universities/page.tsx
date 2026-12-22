import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { newId } from "../catalog/_lib/run";
import { P } from "../catalog/_lib/permissions";
import { listPrograms, listUniversities } from "../catalog/_lib/repo";
import { mergeUniversities } from "../catalog/actions";
import Link from "next/link";
import { Badge, Card, Flash, PageHeader, Table, btn, btnPrimary, input, sp1, type SP } from "../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function UniversitiesPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.universitiesEdit), searchParams]);
  const [unis, progs] = await Promise.all([listUniversities(), listPrograms()]);
  return (
    <main className="mx-auto max-w-5xl p-4">
      <PageHeader title="Universities" actions={<Link className={btnPrimary} href={`/admin/universities/${newId("uni")}`}>New university</Link>} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Table head={["Name", "Code", "City", "Ranking", "Partner", "Programmes", "Status"]}>
        {unis.map((u) => <tr key={u.id}><td className="px-2 py-2"><Link className="underline" href={`/admin/universities/${u.id}`}>{u.name}</Link></td><td className="px-2 py-2 font-mono">{u.universityCode}</td><td className="px-2 py-2">{u.city}</td><td className="px-2 py-2">{u.ranking ?? "-"}</td><td className="px-2 py-2">{u.partnership ? <Badge tone="good">partner</Badge> : "-"}</td><td className="px-2 py-2">{progs.filter((p) => p.universityId === u.id).length}</td><td className="px-2 py-2">{u.status}</td></tr>)}
      </Table>
      <Card title="Merge duplicate universities">
        <Form action={mergeUniversities} className="flex flex-wrap gap-2">
          <select name="keepId" className={`${input} max-w-xs`} aria-label="Keep">{unis.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
          <select name="dropId" className={`${input} max-w-xs`} aria-label="Merge away">{unis.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
          <input name="reason" required minLength={5} className={`${input} max-w-xs`} placeholder="Reason" aria-label="Reason" />
          <SubmitButton className={btn}>Merge (second into first)</SubmitButton>
        </Form>
      </Card>
    </main>
  );
}
