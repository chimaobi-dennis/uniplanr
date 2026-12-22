import Link from "next/link";
import { Clock, MapPin } from "lucide-react";
import type { ProgramEditionView } from "@/contracts";
import { formatDeadline, formatDuration, formatMoney, humanize, LEVEL_LABEL, STATUS_LABEL, TERM_LABEL } from "../_lib/format";

export function ProgramCard({ v }: { v: ProgramEditionView }) {
  const { program: p, university: u, edition: e } = v;
  const dl = e.deadlines.application;
  const dur = formatDuration(p.durationMonths);
  return (
    <li className="relative flex flex-col rounded-3xl border border-ink/10 bg-white p-6">
      <p className="text-sm font-medium text-muted">{u.name}</p>
      <h3 className="mt-2 font-display text-lg font-semibold leading-snug">
        <Link href={`/programs/${p.slug}`} className="after:absolute after:inset-0 hover:underline focus-visible:outline-2">{p.name}</Link>
      </h3>
      <p className="mt-1 text-sm text-muted">{humanize(p.field)} · {LEVEL_LABEL[p.level] ?? p.level}</p>
      <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {u.city && <span className="flex items-center gap-1.5"><MapPin size={14} aria-hidden /> {u.city}</span>}
        {dur && <span className="flex items-center gap-1.5"><Clock size={14} aria-hidden /> {dur}</span>}
      </p>
      <ul className="mt-4 flex flex-wrap gap-1.5 text-xs font-medium">
        <li className="rounded-full bg-ink/5 px-2.5 py-1">{STATUS_LABEL[e.status]} · {TERM_LABEL[e.intakeTerm]} {e.academicYear}</li>
        {u.partnership && <li className="rounded-full bg-brand px-2.5 py-1">Partner university</li>}
        {e.siEligible && <li className="rounded-full bg-lilac px-2.5 py-1">SI scholarship eligible</li>}
      </ul>
      <div className="mt-auto space-y-1 pt-6 text-sm text-muted">
        {dl && <p>Deadline: <span className="font-medium text-ink">{formatDeadline(dl)}</span></p>}
        {e.tuition.tuitionTotal && <p>Tuition: <span className="font-medium text-ink">{formatMoney(e.tuition.tuitionTotal)}</span> total</p>}
      </div>
    </li>
  );
}
