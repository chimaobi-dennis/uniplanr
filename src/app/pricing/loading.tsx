export default function Loading() {
  return <div role="status" aria-label="Loading" className="mx-auto w-full max-w-5xl space-y-4 px-4 py-12"><div className="up-skeleton h-8 w-40 rounded-xl bg-ink/10" /><div className="grid gap-4 md:grid-cols-3"><div className="up-skeleton h-72 rounded-3xl bg-ink/10" /><div className="up-skeleton h-72 rounded-3xl bg-ink/10" /><div className="up-skeleton h-72 rounded-3xl bg-ink/10" /></div></div>;
}
