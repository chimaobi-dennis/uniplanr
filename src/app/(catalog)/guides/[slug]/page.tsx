import type { Metadata } from "next";
import { ProgramDetailSkeleton } from "@/components/skeletons";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { Breadcrumbs } from "../../_components/breadcrumbs";
import { getPublicPost } from "../../_lib/posts";
import { absUrl } from "../../_lib/site";

export const metadata: Metadata = { title: "Guide", alternates: { canonical: absUrl("/guides") } };

async function Post({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  const post = await getPublicPost(slug);
  if (!post) notFound();
  // Body is plain text with blank-line paragraphs: rendered as text nodes, never as HTML.
  const paragraphs = post.body.split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
  return (
    <article className="mx-auto max-w-2xl px-6 pb-16 pt-12">
      <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Guides", href: "/guides" }, { name: post.title }]} />
      <h1 className="mt-6 font-display text-4xl font-bold tracking-tight">{post.title}</h1>
      <div className="mt-6 space-y-4 text-lg leading-relaxed">{paragraphs.map((t, i) => <p key={i}>{t}</p>)}</div>
    </article>
  );
}

export default function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  return <Suspense fallback={<ProgramDetailSkeleton />}><Post params={params} /></Suspense>;
}
