import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { newId } from "../_lib/run";
import { P } from "../_lib/permissions";
import { listPrograms, listUniversities } from "../_lib/repo";
import { findDuplicatePrograms } from "../_lib/staleness";
import { mergePrograms, saveProgram } from "../actions";
import { Card, Field, Flash, PageHeader, Table, btn, btnPrimary, input, sp1, type SP } from "../_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function ProgrammesPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.catalogRead), searchParams]);
  const [programs, unis] = await Promise.all([listPrograms(), listUniversities()]);
  const dups = findDuplicatePrograms(programs);
  return (
    <main className="mx-auto max-w-6xl p-4">
      <PageHeader title="Programmes (stable identity)" sub="Editions hold the yearly data; the programme keeps its slug." />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Table head={["Name", "Slug", "University", "Level", "Field", "Status"]}>
        {programs.map((p) => <tr key={p.id}><td className="px-2 py-2">{p.name}</td><td className="px-2 py-2 font-mono">{p.slug}</td><td className="px-2 py-2">{unis.find((u) => u.id === p.universityId)?.name}</td><td className="px-2 py-2">{p.level}</td><td className="px-2 py-2">{p.field}</td><td className="px-2 py-2">{p.status}</td></tr>)}
      </Table>
      <Card title="Create programme">
        <Form action={saveProgram} className="grid grid-cols-3 gap-3">
          <input type="hidden" name="id" value={`${newId("prog")}`} />
          <Field label="Name"><input name="name" required className={input} /></Field>
          <Field label="Slug"><input name="slug" required pattern="[a-z0-9-]+" className={input} /></Field>
          <Field label="University"><select name="universityId" className={input}>{unis.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
          <Field label="Level"><select name="level" className={input}>{["bachelor", "master", "phd"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Field"><input name="field" required className={input} /></Field>
          <Field label="Reason"><input name="reason" className={input} /></Field>
          <SubmitButton className={btnPrimary}>Create</SubmitButton>
        </Form>
      </Card>
      <Card title={`Possible duplicates (${dups.length})`}>
        {dups.length === 0 && <p className="text-sm text-neutral-600">None found.</p>}
        {dups.map(([a, b]) => (
          <Form key={a.id + b.id} action={mergePrograms} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
            <span>{a.name} ↔ {b.name}</span>
            <input type="hidden" name="keepId" value={a.id} /><input type="hidden" name="dropId" value={b.id} />
            <input name="reason" required minLength={5} placeholder="Reason" className={`${input} max-w-xs`} aria-label="Reason" />
            <SubmitButton className={btn}>Merge into first (history kept, slug redirects)</SubmitButton>
          </Form>
        ))}
      </Card>
    </main>
  );
}
