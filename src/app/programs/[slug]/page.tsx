import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, Check, Clock, FileText, GraduationCap, MapPin, Wallet } from "lucide-react";
import { links } from "@/lib/links";
import { durationYears, formatSek, getSampleProgram, parseSek, samplePrograms } from "@/lib/sample-programs";
import { ButtonLink } from "@/components/ui/button";
import { ProgramCard } from "@/components/programs/program-card";

export function generateStaticParams() {
  return samplePrograms.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: PageProps<"/programs/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const p = getSampleProgram(slug);
  if (!p) return {};
  return { title: `${p.title} – ${p.university} – Uniplanr`, description: p.description };
}

const docNotes: Record<string, string> = {
  SOP: "Statement of purpose explaining your goals and fit",
  CV: "Up-to-date curriculum vitae",
  Transcripts: "Official transcripts from previous studies",
  LOR: "Letters of recommendation",
  "TOEFL/IELTS": "Proof of English proficiency",
  GMAT: "GMAT score report",
  Degree: "Bachelor's degree certificate",
  Portfolio: "Portfolio of previous work",
};

export default async function ProgramDetailPage({ params }: PageProps<"/programs/[slug]">) {
  const { slug } = await params;
  const p = getSampleProgram(slug);
  if (!p) notFound();

  const perYear = parseSek(p.tuitionPerYear);
  const years = durationYears(p.duration);
  const related = samplePrograms.filter((x) => x.slug !== p.slug && (x.field === p.field || x.university === p.university)).slice(0, 3);

  const facts = [
    { icon: Clock, label: "Duration", value: p.duration },
    { icon: MapPin, label: "Location", value: `${p.city}, Sweden` },
    { icon: Wallet, label: "Tuition / year", value: p.tuitionPerYear },
    { icon: GraduationCap, label: "Level", value: "Master's" },
  ];

  return (
    <div className="mx-auto max-w-6xl px-6 pb-8 pt-10">
      <Link href="/programs" className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-ink">
        <ArrowLeft size={16} aria-hidden /> All programs
      </Link>

      <header className="mt-6">
        <p className="text-sm font-medium text-muted">{p.university} · {p.field}</p>
        <h1 className="mt-2 max-w-3xl font-display text-4xl font-bold leading-tight tracking-tight sm:text-5xl">{p.title}</h1>
      </header>

      <dl className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        {facts.map(({ icon: Icon, label, value }) => (
          <div key={label} className="rounded-2xl bg-lilac/60 p-4">
            <dt className="flex items-center gap-2 text-xs font-medium text-muted">
              <Icon size={14} aria-hidden /> {label}
            </dt>
            <dd className="mt-1 font-display text-lg font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-12">
          <section aria-labelledby="overview">
            <h2 id="overview" className="font-display text-2xl font-bold">Overview</h2>
            <p className="mt-3 max-w-2xl leading-relaxed text-muted">{p.description}</p>
          </section>

          <section aria-labelledby="documents">
            <h2 id="documents" className="font-display text-2xl font-bold">Required documents</h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {p.documents.map((d) => (
                <li key={d} className="flex gap-3 rounded-2xl border border-ink/10 p-4">
                  <FileText size={18} aria-hidden className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold">{d}</p>
                    <p className="text-sm text-muted">{docNotes[d] ?? "Required by the programme"}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="costs">
            <h2 id="costs" className="font-display text-2xl font-bold">Estimated tuition</h2>
            <div className="mt-4 overflow-hidden rounded-2xl border border-ink/10">
              <table className="w-full text-sm">
                <tbody className="divide-y divide-ink/10">
                  <tr>
                    <th scope="row" className="px-4 py-3 text-left font-medium text-muted">Tuition per year</th>
                    <td className="px-4 py-3 text-right">{formatSek(perYear)}</td>
                  </tr>
                  <tr>
                    <th scope="row" className="px-4 py-3 text-left font-medium text-muted">Duration</th>
                    <td className="px-4 py-3 text-right">{years} {years === 1 ? "year" : "years"}</td>
                  </tr>
                  <tr className="bg-brand/40">
                    <th scope="row" className="px-4 py-3 text-left font-semibold">Total tuition</th>
                    <td className="px-4 py-3 text-right font-display text-base font-bold">{formatSek(perYear * years)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted">Excludes living costs and any scholarships. Confirm current fees with the university.</p>
          </section>

          <section aria-labelledby="match">
            <h2 id="match" className="font-display text-2xl font-bold">Why it matches you</h2>
            <ul className="mt-4 space-y-3">
              {[
                `Your interests align with ${p.field}`,
                `Tuition of ${p.tuitionPerYear} per year fits typical budget ranges`,
                `${p.documents.length} required documents, which Uniplanr can track for you`,
              ].map((r) => (
                <li key={r} className="flex gap-3">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-ink text-brand">
                    <Check size={12} aria-hidden />
                  </span>
                  {r}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-muted">Sample explanation. Real matches are generated from your profile once you sign up.</p>
          </section>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-3xl border border-ink/10 bg-white p-6 shadow-xl shadow-ink/5">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span>Match score</span>
              <span>{p.match}%</span>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-ink/10" role="img" aria-label={`${p.match} percent match`}>
              <div className="h-full rounded-full bg-ink" style={{ width: `${p.match}%` }} />
            </div>
            <p className="mt-6 font-display text-3xl font-bold">{p.tuitionPerYear}<span className="text-base font-medium text-muted"> / year</span></p>
            <ButtonLink href={links.getStarted} className="mt-6 w-full">Start application</ButtonLink>
            <ButtonLink href="/programs" variant="outline" className="mt-3 w-full">Compare other programs</ButtonLink>
            <p className="mt-5 flex items-start gap-2 text-xs text-muted">
              <CalendarClock size={14} aria-hidden className="mt-0.5 shrink-0" />
              Deadlines and intakes are shown once this programme is connected to live data.
            </p>
          </div>
        </aside>
      </div>

      {related.length > 0 && (
        <section aria-labelledby="related" className="mt-16">
          <h2 id="related" className="font-display text-2xl font-bold">Similar programs</h2>
          <ul className="mt-6 grid gap-5 md:grid-cols-3">
            {related.map((r) => <ProgramCard key={r.slug} p={r} layout="grid" />)}
          </ul>
        </section>
      )}
    </div>
  );
}
