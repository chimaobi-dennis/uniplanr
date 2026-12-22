import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import Link from "next/link";
import { guardPage } from "@/modules/admin";
import { P } from "../catalog/_lib/permissions";
import { listCountries, listUniversities } from "../catalog/_lib/repo";
import { saveCountry } from "./actions";
import { Badge, Card, Field, Flash, PageHeader, Table, btn, btnPrimary, input, sp1, type SP } from "../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function CountriesPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.countriesEdit), searchParams]);
  const [all, unis] = await Promise.all([listCountries(), listUniversities()]);
  const only = sp1(q.show) === "destinations", find = (sp1(q.q) ?? "").trim().toLowerCase(), editCode = sp1(q.edit);
  const rows = all.filter((c) => (!only || c.isStudyDestination) && (!find || c.name.toLowerCase().includes(find) || c.code.toLowerCase() === find));
  const uniCount = new Map<string, number>();
  for (const u of unis) uniCount.set(u.country, (uniCount.get(u.country) ?? 0) + 1);
  const editing = editCode ? all.find((c) => c.code === editCode) : undefined;
  const dest = all.filter((c) => c.isStudyDestination).length;
  return (
    <main className="mx-auto max-w-5xl p-4">
      <PageHeader title="Countries" sub={`${dest} study destination${dest === 1 ? "" : "s"} of ${all.length} countries. Every country picker in the admin and on the student site reads this list.`} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Card title={editing ? `Edit ${editing.name}` : "Add or update a country"}>
        <Form action={saveCountry} key={editing?.code ?? "new"} className="grid grid-cols-3 gap-3">
          <Field label="Code (ISO, 2 letters)"><input name="iso" required maxLength={2} defaultValue={editing?.code ?? ""} readOnly={!!editing} className={input} placeholder="SE" /></Field>
          <Field label="Name"><input name="name" required defaultValue={editing?.name ?? ""} className={input} /></Field>
          <Field label="Continent"><input name="continent" defaultValue={editing?.continent ?? ""} className={input} /></Field>
          <Field label="Time zone (IANA)"><input name="timezone" defaultValue={editing?.timezone ?? ""} className={input} placeholder="Europe/Stockholm" /></Field>
          <Field label="Phone code"><input name="phoneCode" defaultValue={editing?.phoneCode ?? ""} className={input} placeholder="+46" /></Field>
          <Field label="Reason (kept in the audit log)"><input name="reason" required minLength={5} className={input} /></Field>
          <label className="col-span-3 flex items-center gap-2 text-sm"><input type="checkbox" name="isStudyDestination" defaultChecked={editing?.isStudyDestination ?? false} /> Study destination (students can choose it; steps and knowledge can be scoped to it)</label>
          <div className="col-span-3 flex gap-2"><SubmitButton className={btnPrimary}>{editing ? "Save changes" : "Save country"}</SubmitButton>{editing && <Link className={btn} href="/admin/countries">Cancel</Link>}</div>
        </Form>
      </Card>
      <form method="get" className="my-3 flex flex-wrap items-center gap-2 text-sm">
        <input name="q" defaultValue={sp1(q.q) ?? ""} placeholder="Search by name or code" aria-label="Search" className={`${input} max-w-xs`} />
        <label className="flex items-center gap-1"><input type="checkbox" name="show" value="destinations" defaultChecked={only} /> Study destinations only</label>
        <SubmitButton className={btn}>Filter</SubmitButton>
      </form>
      <Table head={["Code", "Country", "Continent", "Universities", "Study destination", ""]}>
        {rows.map((c) => (
          <tr key={c.code}>
            <td className="px-2 py-2 font-mono">{c.code}</td><td className="px-2 py-2">{c.name}</td><td className="px-2 py-2">{c.continent ?? ""}</td>
            <td className="px-2 py-2">{uniCount.get(c.code) ?? 0}</td>
            <td className="px-2 py-2">{c.isStudyDestination ? <Badge tone="good">Study destination</Badge> : <Badge>Not offered</Badge>}</td>
            <td className="px-2 py-2"><Link className="underline" href={`/admin/countries?edit=${c.code}`}>Edit</Link></td>
          </tr>
        ))}
      </Table>
    </main>
  );
}
