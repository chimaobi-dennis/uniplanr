import type { Metadata } from "next";
import { ProgramListSkeleton } from "@/components/skeletons";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Breadcrumbs } from "../_components/breadcrumbs";
import { listPublicPosts } from "../_lib/posts";
import { absUrl } from "../_lib/site";

export const metadata: Metadata = {
  title: "Guides",
  description: "Practical guides for applying to study in Sweden and beyond.",
  alternates: { canonical: absUrl("/guides") },
};

async function Posts() {
  await connection();
  const posts = await listPublicPosts();
  if (posts.length === 0) return <p className="mt-8 text-muted">No guides are published yet. Meanwhile, <Link className="underline" href="/programs">browse programmes</Link>.</p>;
  return (
    <ul className="mt-8 grid gap-5 sm:grid-cols-2">
      {posts.map((p) => (
        <li key={p.id} className="rounded-3xl border border-ink/10 bg-white p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{p.category}</p>
          <h2 className="mt-1 font-display text-xl font-semibold"><Link href={`/guides/${p.slug}`} className="underline-offset-4 hover:underline">{p.title}</Link></h2>
        </li>
      ))}
    </ul>
  );
}

export default function GuidesPage() {
  return (
    <section className="mx-auto max-w-6xl px-6 pb-16 pt-12">
      <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Guides" }]} />
      <h1 className="mt-6 font-display text-4xl font-bold tracking-tight">Guides</h1>
      <Suspense fallback={<ProgramListSkeleton count={3} />}><Posts /></Suspense>
    </section>
  );
}
