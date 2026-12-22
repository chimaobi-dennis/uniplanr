import Link from "next/link";
import { documentStartHref } from "@/modules/documents";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/ui/button";
import { Card, DeadlineText } from "../../../../_components/bits";
import { loadPlan } from "../../../../_lib/load-plan";
import { apis } from "@/app/(student)/_lib/apis";
import { safeExternalHref } from "../../../../_lib/actions";

export const metadata = { title: "Scholarship · Uniplanr" };
const MODE = { separate_application: "Apply separately on the funder's site", automatic_with_admission: "Considered automatically when you apply for the programme", nomination_by_university: "The university nominates candidates", unknown: "Check the funder's page: we could not confirm how to apply" } as const;

export default async function ScholarshipPage({ params }: PageProps<"/plan/[id]/scholarships/[editionId]">) {
  const { id, editionId } = await params;
  const ctx = await loadPlan(id, `/plan/${id}/scholarships/${editionId}`);
  if (!ctx.entitlements.features.scholarshipMatching) {
    return (
      <div className="mx-auto max-w-xl space-y-3 text-center">
        <h1 className="font-display text-2xl font-semibold">Scholarship details are part of Pro</h1>
        <p className="text-sm text-muted">Your admission plan stays free. Pro shows which scholarships fit you and how to apply.</p>
        <ButtonLink href="/pricing?from=scholarships">See Pro</ButtonLink>
      </div>
    );
  }
  const v = await (await apis()).catalog.getScholarshipEdition(editionId);
  if (!v) notFound();
  const r = v.edition.requirements;
  const apply = r.applyUrl ? safeExternalHref(r.applyUrl) : null;
  const write = (type: string, promptId?: string) => documentStartHref({ type: "scholarship_edition", id: editionId }, type, promptId);

  return (
    <article className="mx-auto max-w-2xl space-y-5">
      <Link href={`/plan/${id}?track=scholarships`} className="text-sm font-semibold underline">← Scholarships</Link>
      <header><p className="text-sm text-muted">{v.scholarship.funder} · {v.edition.cycle}</p><h1 className="font-display text-2xl font-semibold">{v.scholarship.name}</h1>{v.edition.amountText && <p className="text-sm">{v.edition.amountText}</p>}</header>
      <Card title="How to apply">
        <p className="text-sm">{MODE[r.applicationMode]}.{r.needsAccount ? " You need an account there." : ""}</p>
        {apply && <a href={apply} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block rounded-full bg-brand px-5 py-2.5 text-sm font-semibold">Open the application</a>}
        {r.deadlines.submission && <div className="mt-3"><p className="text-xs font-semibold uppercase text-muted">Deadline</p><DeadlineText deadline={r.deadlines.submission} now={ctx.now} viewerTz={ctx.timeZone} /></div>}
        {r.deadlines.relationToAdmission === "after_admission_offer" && <p className="mt-2 text-sm">Opens after you receive an admission offer.</p>}
      </Card>
      <Card title="Documents">
        <ul className="divide-y divide-ink/10">
          {r.documents.map((d) => (
            <li key={d.type} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div><p className="text-sm font-semibold capitalize">{d.type.replace(/_/g, " ")} <span className="text-xs font-normal text-muted">{d.required ? "Required" : "Optional"}</span></p>
                <p className="text-xs text-muted">{[d.wordLimit && `${d.wordLimit} words`, d.pageLimit && `${d.pageLimit} pages`, d.instructions].filter(Boolean).join(" · ")}</p></div>
              {d.aiAssistance !== "forbidden" && <ButtonLink size="sm" href={write(d.type)}>Write with Uniplanr</ButtonLink>}
            </li>
          ))}
        </ul>
      </Card>
      {r.essayPrompts.length > 0 && (
        <Card title="Essays">
          <ul className="space-y-4">
            {r.essayPrompts.map((p) => (
              <li key={p.id} className="space-y-2"><blockquote className="border-l-4 border-ink/20 pl-3 text-sm">{p.prompt}</blockquote>
                <p className="text-xs text-muted">{p.wordLimit ? `${p.wordLimit} words max` : ""}{p.evaluationEmphasis ? ` · Judged on: ${p.evaluationEmphasis}` : ""}</p>
                <ButtonLink size="sm" href={write("scholarship_essay", p.id)}>Write with Uniplanr</ButtonLink></li>
            ))}
          </ul>
        </Card>
      )}
      {r.references && r.references.count > 0 && (
        <Card title="References"><p className="text-sm">{r.references.count} needed{r.references.whoMayWrite ? `. ${r.references.whoMayWrite}.` : "."}</p>{r.references.submission && <p className="text-sm text-muted">{r.references.submission}</p>}
          <ButtonLink size="sm" variant="outline" className="mt-3" href={write("recommendation_request")}>Draft a request to your referee</ButtonLink></Card>
      )}
      {r.unknownFields.length > 0 && <p className="text-xs text-muted">Not confirmed yet: {r.unknownFields.join(", ")}.</p>}
    </article>
  );
}
