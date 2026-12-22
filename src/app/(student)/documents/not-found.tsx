import Link from "next/link";

export default function DocumentsNotFound() {
  return (
    <main id="main" className="mx-auto max-w-2xl space-y-4 px-4 py-16">
      <h1 className="font-heading text-3xl font-semibold">This page could not be found</h1>
      <p className="text-sm text-ink/80">The programme, scholarship or document you asked for does not exist, or it is not yours.</p>
      <Link href="/documents" className="text-sm font-semibold underline">Back to your documents</Link>
    </main>
  );
}
