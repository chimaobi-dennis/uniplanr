import { connection } from "next/server";
import type { Metadata } from "next";
import { absUrl } from "../_lib/site";
import Link from "next/link";
import { loadAllViews, loadStudyDestinations, loadUniversities } from "../_lib/data";
import { pickCurrent } from "../_lib/search";
import { Breadcrumbs } from "../_components/breadcrumbs";

export const metadata: Metadata = {
  title: "Study destinations",
  description: "Where you can study with Uniplanr: countries, cities and the programmes available in each.",
  alternates: { canonical: absUrl("/study-destinations") },
};

/** Blocking route: reads the live catalogue, which does not exist at build time. */
export const instant = false;

export default async function StudyDestinationsPage() {
  await connection(); // catalogue reads need the configured modules: rendered on demand, then cached by the "use cache" reads
  const [unis, all, destinations] = await Promise.all([loadUniversities(), loadAllViews(), loadStudyDestinations()]);
  const names = new Intl.DisplayNames("en", { type: "region" });
  const programs = pickCurrent(all);
  // The Countries list decides what is a destination, so a newly enabled country shows up before it has a university.
  const countries = destinations.map((c) => c.code);
  const nameOf = new Map(destinations.map((c) => [c.code, c.name]));
  return (
    <section className="mx-auto max-w-6xl px-6 pb-16 pt-12">
      <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Study destinations" }]} />
      <h1 className="mt-6 font-display text-4xl font-bold tracking-tight">Study destinations</h1>
      <ul className="mt-8 grid gap-5 sm:grid-cols-2">
        {countries.map((c) => {
          const us = unis.filter((u) => u.country === c);
          const cities = [...new Set(us.map((u) => u.city).filter(Boolean))] as string[];
          const n = programs.filter((v) => v.university.country === c).length;
          return (
            <li key={c} className="rounded-3xl border border-ink/10 bg-white p-6">
              <h2 className="font-display text-2xl font-semibold">{nameOf.get(c) ?? names.of(c) ?? c}</h2>
              <p className="mt-2 text-sm text-muted">{us.length} universities · {n} programmes{cities.length ? ` · ${cities.join(", ")}` : ""}</p>
              <p className="mt-4 flex gap-4 text-sm font-medium">
                <Link className="underline" href="/programs">Browse programmes</Link>
                <Link className="underline" href="/universities">Universities</Link>
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
