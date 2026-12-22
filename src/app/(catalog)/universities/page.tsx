import { connection } from "next/server";
import type { Metadata } from "next";
import { absUrl } from "../_lib/site";
import Link from "next/link";
import { loadAllViews, loadUniversities } from "../_lib/data";
import { universitySlug } from "../_lib/format";
import { pickCurrent } from "../_lib/search";
import { Breadcrumbs } from "../_components/breadcrumbs";

export const metadata: Metadata = {
  title: "Universities in Sweden",
  description: "Swedish universities on Uniplanr with their master's programmes, cities and partnership status.",
  alternates: { canonical: absUrl("/universities") },
};

/** Blocking route: reads the live catalogue, which does not exist at build time. */
export const instant = false;

export default async function UniversitiesPage() {
  await connection(); // catalogue reads need the configured modules: rendered on demand, then cached by the "use cache" reads
  const [unis, all] = await Promise.all([loadUniversities(), loadAllViews()]);
  const count = new Map<string, number>();
  for (const v of pickCurrent(all)) count.set(v.university.id, (count.get(v.university.id) ?? 0) + 1);
  const sorted = [...unis].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section className="mx-auto max-w-6xl px-6 pb-16 pt-12">
      <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Universities" }]} />
      <h1 className="mt-6 font-display text-4xl font-bold tracking-tight">Universities</h1>
      <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {sorted.map((u) => (
          <li key={u.id} className="relative rounded-3xl border border-ink/10 bg-white p-6">
            <h2 className="font-display text-lg font-semibold">
              <Link href={`/universities/${universitySlug(u)}`} className="after:absolute after:inset-0 hover:underline">{u.name}</Link>
            </h2>
            <p className="mt-1 text-sm text-muted">{u.city ?? "Sweden"} · {count.get(u.id) ?? 0} programme{(count.get(u.id) ?? 0) === 1 ? "" : "s"}</p>
            {u.partnership && <p className="mt-3 inline-block rounded-full bg-brand px-3 py-1 text-xs font-semibold">Uniplanr partner</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
