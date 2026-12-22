import { connection } from "next/server";
import Link from "next/link";
import { guardPage } from "@/modules/admin";
import { getGuides } from "@/modules/guides";
import { SubmitButton } from "@/components/ui/submit-button";
import { newId } from "../catalog/_lib/run";
import { P } from "../catalog/_lib/permissions";
import { listKnowledge, listStudyDestinations } from "../catalog/_lib/repo";
import { knowledgeStale } from "../catalog/_lib/staleness";
import { countryName } from "../steps/_components/journey";
import { LEVELS, levelsOf, relatedSteps } from "./_lib/related";
import { Badge, Field, PageHeader, Table, btn, btnPrimary, sp1, type SP } from "../catalog/_components/ui";

const sel = "w-full max-w-44 rounded border border-neutral-300 px-2 py-1 text-sm";

export default async function KnowledgePage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const [, q, all, templates, tracks, destinations] = await Promise.all([guardPage(P.knowledgeRead), searchParams, listKnowledge(), getGuides().listTemplates(), getGuides().listTracks(), listStudyDestinations()]);
  const fCountry = sp1(q.country), fTrack = sp1(q.track), fLevel = sp1(q.level), fStatus = sp1(q.status);
  // Study destinations from the Countries list, plus any country an existing entry is already tagged with.
  const countries = [...new Set([...destinations.map((c) => c.code), ...all.flatMap((e) => e.appliesTo.countries)])].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const entries = all.filter((e) => (!fCountry || e.appliesTo.countries.includes(fCountry)) && (!fTrack || e.appliesTo.tracks.includes(fTrack)) && (!fLevel || levelsOf(e).includes(fLevel)) && (!fStatus || e.status === fStatus));
  const now = new Date();
  return (
    <main className="mx-auto max-w-6xl p-4">
      <PageHeader title="Knowledge base" sub="Facts the chat assistant uses. Not student steps." actions={<Link className={btnPrimary} href={`/admin/knowledge/${newId("kb")}`}>New fact</Link>} />
      <p className="mb-3 max-w-3xl text-sm text-neutral-700">Each entry is a sourced fact (for example “Sweden: residence permit processing time”). The chat cites published entries only, with the source and the date it was last verified. Students never see this list as a to-do: what they have to <em>do</em> lives under <Link className="underline" href="/admin/steps">Steps</Link>. Tag an entry with the country, level and track it applies to so the chat finds it and you can see which steps it supports.</p>
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3 rounded border border-neutral-200 bg-white p-3">
        <Field label="Country"><select name="country" defaultValue={fCountry ?? ""} className={sel}><option value="">All</option>{countries.map((c) => <option key={c} value={c}>{countryName(c)}</option>)}</select></Field>
        <Field label="Track"><select name="track" defaultValue={fTrack ?? ""} className={sel}><option value="">All</option>{tracks.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</select></Field>
        <Field label="Level"><select name="level" defaultValue={fLevel ?? ""} className={sel}><option value="">All</option>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></Field>
        <Field label="Status"><select name="status" defaultValue={fStatus ?? ""} className={sel}><option value="">All</option><option>draft</option><option>published</option></select></Field>
        <SubmitButton className={btn}>Filter</SubmitButton>
      </form>
      {entries.length === 0 ? <p className="text-sm text-neutral-700">{all.length === 0 ? "No facts yet. Add the first one: a statement, its official source, and when you verified it. The chat will cite it." : "No facts match these filters."}</p> : (
        <Table head={["Fact", "Applies to", "Related steps", "Status", "Verified", "Source"]}>
          {entries.map((e) => {
            const rel = relatedSteps(e, templates);
            return (
              <tr key={e.id}>
                <td className="px-2 py-2"><Link className="underline" href={`/admin/knowledge/${e.id}`}>{e.title}</Link></td>
                <td className="space-x-1 px-2 py-2">{e.appliesTo.countries.map((c) => <Badge key={c}>{countryName(c)}</Badge>)}{levelsOf(e).map((l) => <Badge key={l} tone="good">{l}</Badge>)}{e.appliesTo.tracks.map((t) => <Badge key={t} tone="warn">{tracks.find((x) => x.key === t)?.name ?? t}</Badge>)}{!e.appliesTo.countries.length && !e.appliesTo.tracks.length && <span className="text-xs text-neutral-500">untagged</span>}</td>
                <td className="px-2 py-2">{rel.length ? <Link className="underline" href={`/admin/knowledge/${e.id}#related`}>{rel.length} step{rel.length === 1 ? "" : "s"}</Link> : "-"}</td>
                <td className="px-2 py-2"><Badge tone={e.status === "published" ? "good" : "warn"}>{e.status}</Badge> {knowledgeStale(e, now) && <Badge tone="bad">stale</Badge>}</td>
                <td className="px-2 py-2">{e.lastVerified?.slice(0, 10) ?? "never"}</td><td className="px-2 py-2">{e.sourceUrl ?? <Badge tone="bad">missing</Badge>}</td>
              </tr>
            );
          })}
        </Table>
      )}
    </main>
  );
}
