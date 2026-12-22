import type { Metadata } from "next";
import { absUrl } from "../../_lib/site";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Deadline, ProgramEditionView } from "@/contracts";
import { loadAllViews, loadProgramBySlug } from "../../_lib/data";
import { courseJsonLd, breadcrumbJsonLd } from "../../_lib/jsonld";
import {
  DOC_LABEL, formatDate, formatDeadline, formatDuration, formatMoney, humanize, LEVEL_LABEL, PACE_LABEL, STATUS_LABEL, TERM_LABEL, TEST_LABEL, universitySlug,
} from "../../_lib/format";
import { editionsOfProgram, pickCurrent, similarPrograms } from "../../_lib/search";
import { Breadcrumbs } from "../../_components/breadcrumbs";
import { JsonLd } from "../../_components/json-ld";
import { ProgramCard } from "../../_components/program-card";
import { ButtonLink } from "@/components/ui/button";


/** Rendered on demand, then cached by the `"use cache"` reads; nothing here can be prerendered without a database. Unknown slugs are answered with a real 404 by the proxy. */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/programs/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadProgramBySlug(slug);
  if (!data) return { title: "Programme not found", robots: { index: false } };
  const v = pickCurrent(data.views)[0]!;
  const title = `${v.program.name} at ${v.university.name}`;
  const description = `${title}${v.university.city ? ` in ${v.university.city}` : ""}: requirements, deadlines with time zone, tuition and documents for ${TERM_LABEL[v.edition.intakeTerm]} ${v.edition.academicYear}.`;
  return {
    title, description,
    alternates: { canonical: absUrl(`/programs/${slug}`) },
    openGraph: { title, description, type: "website", url: absUrl(`/programs/${slug}`) },
  };
}

export default async function ProgramPage({ params }: PageProps<"/programs/[slug]">) {
  const { slug } = await params;
  const [data, all] = await Promise.all([loadProgramBySlug(slug), loadAllViews()]);
  if (!data) notFound();
  const v = pickCurrent(data.views)[0]!;
  const { program: p, university: u, edition: e } = v;
  const rounds = editionsOfProgram(data.views, p.id);
  const idx = rounds.findIndex((r) => r.edition.id === e.id);
  const previous: ProgramEditionView | undefined = rounds[idx - 1];
  const next: ProgramEditionView | undefined = rounds.slice(idx + 1).find((r) => r.edition.status === "expected" || r.edition.status === "open");
  const similar = similarPrograms(all, v);
  const req = e.requirements;
  const dl = e.deadlines;
  const dur = formatDuration(p.durationMonths);
  const askHref = `/start?programme=${encodeURIComponent(p.slug)}&edition=${encodeURIComponent(e.id)}`;
  const uniSource = e.sources.find((s) => s.kind === "university_page");
  const portalSource = e.sources.find((s) => s.kind === "admissions_portal");
  const deadlineRows = ([
    ["Application", dl.application], ["Documents", dl.documents], ["Late application window", dl.lateApplication],
    ["Tuition payment", dl.tuitionPayment], ["Admission results", dl.admissionResults], ["Reply to offer", dl.reply],
  ] as [string, Deadline | undefined][]).filter((r): r is [string, Deadline] => !!r[1]);

  return (
    <article className="mx-auto max-w-4xl px-6 pb-20 pt-12">
      <JsonLd data={courseJsonLd(v)} />
      <JsonLd data={breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Programmes", path: "/programs" }, { name: p.name, path: `/programs/${p.slug}` }])} />
      <Breadcrumbs items={[{ name: "Home", href: "/" }, { name: "Programmes", href: "/programs" }, { name: p.name }]} />

      <header className="mt-6">
        <p className="text-sm font-medium text-muted">
          <Link href={`/universities/${universitySlug(u)}`} className="underline-offset-2 hover:underline">{u.name}</Link>{u.city ? ` · ${u.city}` : ""}
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">{p.name}</h1>
        <ul className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
          <li className="rounded-full bg-brand px-3 py-1">{STATUS_LABEL[e.status]}: {TERM_LABEL[e.intakeTerm]} {e.academicYear}</li>
          <li className="rounded-full bg-ink/5 px-3 py-1">{LEVEL_LABEL[p.level] ?? p.level}</li>
          <li className="rounded-full bg-ink/5 px-3 py-1">{humanize(p.field)}</li>
          <li className="rounded-full bg-ink/5 px-3 py-1">Taught in {p.language.toUpperCase()}</li>
          {p.studyPace && <li className="rounded-full bg-ink/5 px-3 py-1">{PACE_LABEL[p.studyPace]}</li>}
          {dur && <li className="rounded-full bg-ink/5 px-3 py-1">{dur}</li>}
          {p.credits && <li className="rounded-full bg-ink/5 px-3 py-1">{p.credits} credits</li>}
          {u.ranking && <li className="rounded-full bg-ink/5 px-3 py-1">University ranking #{u.ranking}</li>}
          {u.partnership && <li className="rounded-full bg-lilac px-3 py-1">Uniplanr partner</li>}
        </ul>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink href={askHref}>Ask Uniplanr about this programme</ButtonLink>
          <ButtonLink href={`/go/portal/${e.id}`} variant="outline" prefetch={false}>Add to my application</ButtonLink>
        </div>
        <p className="mt-3 text-sm text-muted">Official sources:{" "}
          {uniSource ? <a className="underline" href={uniSource.source.url} rel="noopener noreferrer" target="_blank">university page</a> : (u.website && <a className="underline" href={u.website} rel="noopener noreferrer" target="_blank">university website</a>)}
          {portalSource && <>{" · "}<a className="underline" href={portalSource.source.url} rel="noopener noreferrer" target="_blank">admissions portal page</a></>}
          {!portalSource && data.portal && <>{" · "}<a className="underline" href={data.portal.findOnPortal} rel="noopener noreferrer" target="_blank">find on the admissions portal</a></>}
        </p>
        {(e.verifiedAt || e.needsVerification.length > 0) && (
          <p className="mt-2 text-xs text-muted">
            {e.verifiedAt ? `Verified ${formatDate(e.verifiedAt, u.timeZone)}.` : ""}
            {e.needsVerification.length > 0 ? ` Still being verified: ${e.needsVerification.map(humanize).join(", ")}. Always confirm on the official page.` : ""}
          </p>
        )}
      </header>

      <Section id="dates" title="Key dates">
        {deadlineRows.length === 0 ? <p className="text-muted">Dates for this round are not published yet.</p> : (
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-[14rem_1fr]">
            {deadlineRows.map(([label, d]) => (
              <div key={label} className="contents"><dt className="font-medium">{label}</dt><dd><time dateTime={d.at}>{formatDeadline(d)}</time></dd></div>
            ))}
          </dl>
        )}
        <p className="mt-3 text-sm text-muted">Times are shown in the university&apos;s time zone ({u.timeZone}).</p>
      </Section>

      <Section id="tuition" title="Tuition and fees">
        <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-[14rem_1fr]">
          {e.tuition.applicationFee && <div className="contents"><dt className="font-medium">Application fee</dt><dd>{formatMoney(e.tuition.applicationFee)}</dd></div>}
          {e.tuition.tuitionFirstInstalment && <div className="contents"><dt className="font-medium">First instalment</dt><dd>{formatMoney(e.tuition.tuitionFirstInstalment)}</dd></div>}
          {e.tuition.tuitionTotal && <div className="contents"><dt className="font-medium">Total tuition</dt><dd>{formatMoney(e.tuition.tuitionTotal)}</dd></div>}
        </dl>
        {!e.tuition.tuitionTotal && !e.tuition.applicationFee && <p className="text-muted">Tuition for this round is not published yet.</p>}
        <p className="mt-3 text-sm text-muted">Fees apply to applicants from outside the EU/EEA{e.tuition.euFree ? "; EU/EEA citizens study tuition-free" : ""}.</p>
      </Section>

      <Section id="requirements" title="Admission requirements">
        <ul className="list-disc space-y-2 pl-5">
          {req.degree && <li><strong>Degree:</strong> {LEVEL_LABEL[req.degree.minLevel] ?? req.degree.minLevel} or equivalent{req.degree.acceptedFields.length ? ` in ${req.degree.acceptedFields.map(humanize).join(", ")}` : ""}.{req.degree.text ? ` ${req.degree.text}` : ""}</li>}
          {req.grade?.minimum && <li><strong>Grades:</strong> minimum {req.grade.minimum.value} ({req.grade.minimum.scale.replace(/_/g, " ")}){req.grade.mandatory ? "" : ", recommended"}.</li>}
          {req.languages.map((l) => (
            <li key={l.test}><strong>English:</strong> {TEST_LABEL[l.test] ?? l.test}{l.minOverall ? ` ${l.minOverall} overall` : ""}{l.minSubscore ? `, ${l.minSubscore} in each part` : ""}.{l.exemptions.length ? ` Exemptions: ${l.exemptions.join("; ")}.` : ""}</li>
          ))}
          {req.prerequisites.map((r) => <li key={r.subject}><strong>Prerequisite:</strong> {r.minCredits} ECTS in {humanize(r.subject)}.</li>)}
          {req.workExperienceYearsMin ? <li><strong>Work experience:</strong> at least {req.workExperienceYearsMin} year(s).</li> : null}
          {req.otherNotes.map((n) => <li key={n}>{n}</li>)}
        </ul>
        {req.selectionCriteria.length > 0 && <p className="mt-4"><strong>Selection:</strong> {req.selectionCriteria.join(" · ")}</p>}
        <p className="mt-4"><Link href={askHref} className="font-medium underline">Check whether you meet these requirements</Link></p>
      </Section>

      {req.documents.length > 0 && (
        <Section id="documents" title="Documents you need">
          <ul className="space-y-2">
            {req.documents.map((d) => (
              <li key={d.type}>
                <strong>{DOC_LABEL(d.type)}</strong>{d.required ? "" : " (optional)"}
                {d.wordLimit ? ` · up to ${d.wordLimit} words` : ""}{d.pageLimit ? ` · up to ${d.pageLimit} pages` : ""}
                {d.aiAssistance === "forbidden" ? " · AI assistance not allowed" : d.aiAssistance === "restricted" ? " · AI assistance restricted" : ""}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section id="rounds" title="Admission rounds">
        <ul className="space-y-1">
          <li><strong>This round:</strong> {TERM_LABEL[e.intakeTerm]} {e.academicYear} ({STATUS_LABEL[e.status].toLowerCase()})</li>
          {previous && <li><strong>Previous round:</strong> {TERM_LABEL[previous.edition.intakeTerm]} {previous.edition.academicYear}{previous.edition.deadlines.application ? `, deadline was ${formatDeadline(previous.edition.deadlines.application)}` : ""}</li>}
          {next ? <li><strong>Next round:</strong> {TERM_LABEL[next.edition.intakeTerm]} {next.edition.academicYear} ({STATUS_LABEL[next.edition.status].toLowerCase()})</li>
            : (e.status === "closed" || e.status === "archived") && <li><strong>Next round:</strong> expected, dates not yet announced. Ask Uniplanr to remind you.</li>}
        </ul>
      </Section>

      {(data.scholarships.length > 0 || e.siEligible) && (
        <Section id="scholarships" title="Scholarships">
          <ul className="space-y-2">
            {e.siEligible && <li>This programme is eligible for the Swedish Institute scholarship (check the official call for current rules).</li>}
            {data.scholarships.map((s) => (
              <li key={s.edition.id}><strong>{s.scholarship.name}</strong> ({s.scholarship.funder}){s.edition.amountText ? ` · ${s.edition.amountText}` : ""}
                {s.edition.requirements.applicationMode === "automatic_with_admission" ? " · considered automatically with your application" : ""}</li>
            ))}
          </ul>
        </Section>
      )}

      {p.editorial && (p.editorial.about || p.editorial.campus || p.editorial.studentLife || p.editorial.career) && (
        <Section id="about" title="About the programme">
          <p className="mb-4 inline-block rounded-full bg-ink/5 px-3 py-1 text-xs font-semibold">Editorial, not official: written by Uniplanr and reviewed by our team. Requirements above are the source of truth.</p>
          {([["About", p.editorial.about], ["Campus", p.editorial.campus], ["Student life", p.editorial.studentLife], ["Career", p.editorial.career]] as const).map(([t, text]) => text && (
            <div key={t} className="mt-4"><h3 className="font-semibold">{t}</h3><p className="mt-1 text-muted">{text}</p></div>
          ))}
        </Section>
      )}

      {similar.length > 0 && (
        <Section id="similar" title="Similar programmes">
          <ul className="relative grid gap-5 sm:grid-cols-2">{similar.map((s) => <ProgramCard key={s.edition.id} v={s} />)}</ul>
        </Section>
      )}
    </article>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="mt-12">
      <h2 id={`${id}-h`} className="font-display text-2xl font-bold">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}
