import type { Metadata } from "next";
import { ProgramListSkeleton } from "@/components/skeletons";
import { absUrl } from "../_lib/site";
import { connection } from "next/server";
import { Suspense } from "react";
import { loadAllViews } from "../_lib/data";
import { applyFilters, buildFacets, paginate, parseQuery, pickCurrent } from "../_lib/search";
import { Filters } from "../_components/filters";
import { Pagination } from "../_components/pagination";
import { ProgramCard } from "../_components/program-card";
import { JsonLd } from "../_components/json-ld";
import { breadcrumbJsonLd } from "../_lib/jsonld";

export const metadata: Metadata = {
  title: "Master's programmes in Sweden",
  description: "Search master's programmes in Sweden by field, city, tuition, duration, language, intake and deadline, with verified requirements and dates.",
  // Filtered and paginated views canonicalise to the base list so only one URL is indexed.
  alternates: { canonical: absUrl("/programs") },
};

export default function ProgramsPage({ searchParams }: PageProps<"/programs">) {
  return (
    <section className="mx-auto max-w-6xl px-6 pb-16 pt-16">
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Programmes", path: "/programs" }])} />
      <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">Explore master&apos;s programmes</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted">
        Verified requirements, deadlines with time zones, and tuition for each admission round. Ask Uniplanr whether you are eligible.
      </p>
      <Suspense fallback={<ProgramListSkeleton />}>
        <Results searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

async function Results({ searchParams }: { searchParams: PageProps<"/programs">["searchParams"] }) {
  const q = parseQuery(await searchParams);
  await connection(); // "now" is request-time data; keep it out of the prerendered shell
  const all = await loadAllViews();
  const current = pickCurrent(all);
  const filtered = applyFilters(current, q, new Date());
  const pageData = paginate(filtered, q.page);
  return (
    <>
      <div className="mt-8"><Filters q={q} facets={buildFacets(current)} /></div>
      <p className="mt-6 text-sm text-muted" role="status" aria-live="polite">
        {pageData.total} programme{pageData.total === 1 ? "" : "s"} found
      </p>
      {pageData.items.length === 0 ? (
        <p className="mt-10 rounded-3xl border border-ink/10 p-8">No programmes match these filters. Try clearing some, or <a className="underline" href="/start">ask Uniplanr</a> to suggest programmes for your profile.</p>
      ) : (
        <ul className="relative mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {pageData.items.map((v) => <ProgramCard key={v.edition.id} v={v} />)}
        </ul>
      )}
      <Pagination q={q} page={pageData.page} pages={pageData.pages} />
    </>
  );
}
