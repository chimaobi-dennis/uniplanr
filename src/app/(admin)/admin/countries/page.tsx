import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import Link from "next/link";
import { guardPage } from "@/modules/admin";
import { P } from "../catalog/_lib/permissions";
import { listCountries, listUniversities } from "../catalog/_lib/repo";
import { saveCountry } from "./actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { Badge, Card, Labeled, Notice, PageHeader, Table, btn, btnPrimary, inputCls, one, type SP } from "../../_ui";

export default async function CountriesPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q] = await Promise.all([guardPage(P.countriesEdit), searchParams]);
  const [all, unis] = await Promise.all([listCountries(), listUniversities()]);
  const only = one(q.show) === "destinations", find = (one(q.q) ?? "").trim().toLowerCase(), editCode = one(q.edit);
  const rows = all.filter((c) => (!only || c.isStudyDestination) && (!find || c.name.toLowerCase().includes(find) || c.code.toLowerCase() === find));
  const uniCount = new Map<string, number>();
  for (const u of unis) uniCount.set(u.country, (uniCount.get(u.country) ?? 0) + 1);
  const editing = editCode ? all.find((c) => c.code === editCode) : undefined;
  const dest = all.filter((c) => c.isStudyDestination).length;
  return (
    <div className="mx-auto max-w-5xl p-4">
      <PageHeader title="Countries" desc={`${dest} study destination${dest === 1 ? "" : "s"} of ${all.length} countries. Every country picker in the admin and on the student site reads this list.`} />
      <Notice sp={{ ok: one(q.ok), error: one(q.error) }} />
      <Card className="mb-4" title={editing ? `Edit ${editing.name}` : "Add or update a country"}>
        <Form action={saveCountry} key={editing?.code ?? "new"} className="grid grid-cols-3 gap-3">
          <Labeled label="Code (ISO, 2 letters)"><input name="iso" required maxLength={2} defaultValue={editing?.code ?? ""} readOnly={!!editing} className={inputCls} placeholder="SE" /></Labeled>
          <Labeled label="Name"><input name="name" required defaultValue={editing?.name ?? ""} className={inputCls} /></Labeled>
          <Labeled label="Continent"><input name="continent" defaultValue={editing?.continent ?? ""} className={inputCls} /></Labeled>
          <Labeled label="Time zone (IANA)"><input name="timezone" defaultValue={editing?.timezone ?? ""} className={inputCls} placeholder="Europe/Stockholm" /></Labeled>
          <Labeled label="Phone code"><input name="phoneCode" defaultValue={editing?.phoneCode ?? ""} className={inputCls} placeholder="+46" /></Labeled>
          <Labeled label="Reason (kept in the audit log)"><input name="reason" required minLength={5} className={inputCls} /></Labeled>
          <label className="col-span-3 flex items-center gap-2 text-sm"><input type="checkbox" name="isStudyDestination" defaultChecked={editing?.isStudyDestination ?? false} /> Study destination (students can choose it; steps and knowledge can be scoped to it)</label>
          <div className="col-span-3 flex gap-2"><SubmitButton className={btnPrimary}>{editing ? "Save changes" : "Save country"}</SubmitButton>{editing && <Link className={btn} href="/admin/countries">Cancel</Link>}</div>
        </Form>
      </Card>
      <form method="get" className="my-3 flex flex-wrap items-center gap-2 text-sm">
        <input name="q" defaultValue={one(q.q) ?? ""} placeholder="Search by name or code" aria-label="Search" className={`${inputCls} max-w-xs`} />
        <label className="flex items-center gap-1"><input type="checkbox" name="show" value="destinations" defaultChecked={only} /> Study destinations only</label>
        <SubmitButton className={btn}>Filter</SubmitButton>
      </form>
      <Table head={["Code", "Country", "Continent", "Universities", "Study destination", ""]}>
        {rows.map((c) => (
          <tr key={c.code}>
            <td className="px-2 py-2 font-mono">{c.code}</td><td className="px-2 py-2">{c.name}</td><td className="px-2 py-2">{c.continent ?? ""}</td>
            <td className="px-2 py-2">{uniCount.get(c.code) ?? 0}</td>
            <td className="px-2 py-2">{c.isStudyDestination ? <Badge tone="green">Study destination</Badge> : <Badge>Not offered</Badge>}</td>
            <td className="px-2 py-2"><Link className="underline" href={`/admin/countries?edit=${c.code}`}>Edit</Link></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
