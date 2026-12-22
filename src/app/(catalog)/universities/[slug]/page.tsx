import type { Metadata } from "next";
import { absUrl } from "../../_lib/site";
import { notFound } from "next/navigation";
import { loadAllViews, loadUniversities } from "../../_lib/data";
import { universitySlug } from "../../_lib/format";
import { pickCurrent } from "../../_lib/search";
import { universityJsonLd, breadcrumbJsonLd } from "../../_lib/jsonld";
import { Breadcrumbs } from "../../_components/breadcrumbs";
import { JsonLd } from "../../_components/json-ld";
import { ProgramCard } from "../../_components/program-card";

async function find(slug: string) {
  return (await loadUniversities()).find((u) => universitySlug(u) === slug) ?? null;
}


/** Rendered on demand, then cached by the `"use cache"` reads; nothing here can be prerendered without a database. Unknown slugs are answered with a real 404 by the proxy. */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/universities/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const u = await find(slug);
  if (!u) return { title: "University not found", robots: { index: false } };
  return {
    title: `${u.name}: master's programmes`,
    description: `Master's programmes at ${u.name}${u.city ? ` in ${u.city}` : ""}, with requirements, deadlines and tuition.`,
    alternates: { canonical: absUrl(`/universities/${slug}`) },
  };
}

export default async function UniversityPage({ params }: PageProps<"/universities/[slug]">) {
  const { slug } = await params;
  const u = await find(slug);
  if (!u) notFound();
  const programs = pickCurrent(await loadAllViews()).filter((v) => v.university.id === u.id).sort((a, b) => a.program.name.localeCompare(b.program.name));
  return (
    <section className="mx-auto max-w-6xl px-6 pb-16 pt-12">
      <JsonLd data={universityJsonLd({ ...u, slug })} />
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Universities", path: "/universities" }, { name: u.name, path: `/universities/${slug}` }])} />
      <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Universities", href: "/universities" }, { name: u.name }]} />
      <h1 className="mt-6 font-display text-4xl font-bold tracking-tight">{u.name}</h1>
      <p className="mt-3 text-muted">
        {u.city ? `${u.city}, ` : ""}Sweden{u.ranking ? ` · ranking #${u.ranking}` : ""}
        {u.website && <> · <a className="underline" href={u.website} rel="noopener noreferrer" target="_blank">Official website</a></>}
      </p>
      {u.partnership && <p className="mt-3 inline-block rounded-full bg-brand px-3 py-1 text-xs font-semibold">Uniplanr partner university</p>}
      <h2 className="mt-10 font-display text-2xl font-bold">Programmes</h2>
      {programs.length === 0 ? <p className="mt-4 text-muted">No published programmes yet.</p> : (
        <ul className="relative mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{programs.map((v) => <ProgramCard key={v.edition.id} v={v} />)}</ul>
      )}
    </section>
  );
}
