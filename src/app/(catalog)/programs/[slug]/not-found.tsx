import Link from "next/link";

export default function ProgramNotFound() {
  return (
    <section className="mx-auto max-w-2xl px-6 py-24 text-center">
      <h1 className="font-display text-3xl font-bold">We could not find that programme</h1>
      <p className="mt-4 text-muted">It may have been renamed or is no longer offered. Browse current programmes or ask Uniplanr for a suggestion.</p>
      <div className="mt-8 flex justify-center gap-3">
        <Link href="/programs" className="rounded-full bg-brand px-6 py-3 text-sm font-semibold">Browse programmes</Link>
        <Link href="/start" className="rounded-full border border-ink/20 px-6 py-3 text-sm font-semibold">Ask Uniplanr</Link>
      </div>
    </section>
  );
}
