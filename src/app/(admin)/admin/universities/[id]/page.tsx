import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage } from "@/modules/admin";
import { P } from "../../catalog/_lib/permissions";
import { getContentStore } from "@/modules/catalog";
import { getUniversity, listCountries, listEditionViews } from "../../catalog/_lib/repo";
import { addUniversityFile, saveUniversity } from "../../catalog/actions";
import { Card, Field, Flash, PageHeader, Table, btn, btnPrimary, input, sp1, type SP } from "../../catalog/_components/ui";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function UniversityEditor({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, { id }, q] = await Promise.all([guardPage(P.universitiesEdit), params, searchParams]);
  const [u, views, files, countries] = await Promise.all([getUniversity(id), listEditionViews(), getContentStore().listFiles(id), listCountries()]);
  // Study destinations, plus the university's current country if it is not one (so editing never silently changes it).
  const countryOpts = countries.filter((c) => c.isStudyDestination || c.code === u?.country);
  const eds = views.filter((v) => v.university.id === id).map((v) => v.edition);
  return (
    <main className="mx-auto max-w-4xl p-4">
      <PageHeader title={u?.name ?? "New university"} />
      <Flash ok={sp1(q.ok)} error={sp1(q.error)} />
      <Form action={saveUniversity} className="grid grid-cols-3 gap-3">
        <input type="hidden" name="id" value={id} />
        <Field label="Name"><input name="name" required defaultValue={u?.name} className={input} /></Field>
        <Field label="University code (portal prefix)"><input name="universityCode" defaultValue={u?.universityCode} className={input} /></Field>
        <Field label="Country" hint="Only study destinations are listed. Add one under Countries."><select name="country" required defaultValue={u?.country ?? countryOpts[0]?.code ?? ""} className={input}>{countryOpts.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
        <Field label="City"><input name="city" defaultValue={u?.city} className={input} /></Field>
        <Field label="Website"><input name="website" defaultValue={u?.website} className={input} /></Field>
        <Field label="Time zone"><input name="timeZone" defaultValue={u?.timeZone ?? "Europe/Stockholm"} className={input} /></Field>
        <Field label="Ranking"><input name="ranking" type="number" defaultValue={u?.ranking} className={input} /></Field>
        <Field label="Status"><select name="status" defaultValue={u?.status ?? "active"} className={input}><option>active</option><option>inactive</option></select></Field>
        <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name="partnership" defaultChecked={u?.partnership} />Partnership (shown on Partnerships page)</label>
        <Field label="Reason"><input name="reason" className={input} /></Field>
        <SubmitButton className={btnPrimary}>Save</SubmitButton>
      </Form>
      {u && (
        <>
          <Card title={`Files (logo, cover, documents) · ${files.length}`}>
            <ul className="mb-2 text-sm">{files.map((f) => <li key={f.id}>{f.kind}: {f.name}</li>)}</ul>
            <Form action={addUniversityFile} className="grid grid-cols-4 gap-2"><input type="hidden" name="universityId" value={id} />
              <input name="name" required placeholder="Name" className={input} aria-label="File name" /><select name="kind" className={input} aria-label="Kind"><option>logo</option><option>cover</option><option>document</option></select>
              <input name="url" type="url" required placeholder="Storage URL" className={input} aria-label="URL" /><SubmitButton className={btn}>Add</SubmitButton></Form>
            <p className="mt-1 text-xs text-neutral-600">Files live in storage buckets, not on the web server disk.</p>
          </Card>
          <Card title="Linked editions"><Table head={["Edition", "Code", "Status"]}>{eds.map((e) => <tr key={e.id}><td className="px-2 py-2">{e.id}</td><td className="px-2 py-2">{e.programCode}</td><td className="px-2 py-2">{e.status}/{e.reviewStatus}</td></tr>)}</Table></Card>
        </>
      )}
    </main>
  );
}
