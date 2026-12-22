import Link from "next/link";
import type { Facets } from "../_lib/search";
import type { CatalogQuery } from "../_lib/search";
import { humanize } from "../_lib/format";
import { SubmitButton } from "@/components/ui/submit-button";

const cls = "mt-1 w-full rounded-xl border border-ink/20 bg-white px-3 py-2 text-sm";

/** Plain GET form: works without JavaScript, server-side results, shareable URLs. */
export function Filters({ q, facets }: { q: CatalogQuery; facets: Facets }) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- selection is handled by select defaultValue
  const opt = (value: string, label: string, ..._unused: unknown[]) => <option key={value} value={value}>{label}</option>;
  return (
    <form action="/programs" method="get" role="search" aria-label="Filter programmes" className="grid gap-4 rounded-3xl border border-ink/10 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm font-medium sm:col-span-2">Search
        <input name="q" type="search" defaultValue={q.q} placeholder="Programme, university or keyword" className={cls} />
      </label>
      <label className="text-sm font-medium">Field
        <select name="field" defaultValue={q.fields[0] ?? ""} className={cls}>
          <option value="">All fields</option>
          {facets.fields.map((f) => opt(f, humanize(f), q.fields[0]))}
        </select>
      </label>
      <label className="text-sm font-medium">City
        <select name="city" defaultValue={q.city ?? ""} className={cls}><option value="">All cities</option>{facets.cities.map((c) => opt(c, c, q.city))}</select>
      </label>
      <label className="text-sm font-medium">Language
        <select name="language" defaultValue={q.language ?? ""} className={cls}><option value="">Any</option>{facets.languages.map((l) => opt(l, l.toUpperCase(), q.language))}</select>
      </label>
      <label className="text-sm font-medium">Intake
        <select name="intake" defaultValue={q.intake ?? ""} className={cls}>{opt("", "Any", q.intake ?? "")}{opt("autumn", "Autumn", q.intake)}{opt("spring", "Spring", q.intake)}</select>
      </label>
      <label className="text-sm font-medium">Max total tuition (SEK)
        <input name="tuitionMax" type="number" min={0} step={10000} defaultValue={q.tuitionMax} className={cls} />
      </label>
      <label className="text-sm font-medium">Max duration (months)
        <input name="durationMax" type="number" min={1} max={60} defaultValue={q.durationMax} className={cls} />
      </label>
      <label className="text-sm font-medium">Deadline within
        <select name="deadlineDays" defaultValue={String(q.deadlineDays ?? "")} className={cls}>
          {[["", "Any time"], ["30", "30 days"], ["60", "60 days"], ["90", "90 days"]].map(([v, l]) => opt(v!, l!, String(q.deadlineDays ?? "")))}
        </select>
      </label>
      <label className="text-sm font-medium">Sort by
        <select name="sort" defaultValue={q.sort} className={cls}>{opt("deadline", "Nearest deadline", q.sort)}{opt("name", "Name", q.sort)}{opt("tuition", "Lowest tuition", q.sort)}</select>
      </label>
      <label className="flex items-center gap-2 pt-6 text-sm font-medium">
        <input name="scholarship" type="checkbox" value="1" defaultChecked={q.scholarship} className="size-4" /> Scholarship available
      </label>
      <div className="flex items-end gap-3 sm:col-span-2">
        <SubmitButton className="rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">Apply filters</SubmitButton>
        <Link href="/programs" className="text-sm underline underline-offset-2">Clear</Link>
      </div>
    </form>
  );
}
