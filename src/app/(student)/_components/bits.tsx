import Link from "next/link";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import type { Deadline } from "@/contracts";
import { describeDeadline, relativeDue } from "../_lib/format";
import type { Meter } from "../_lib/usage";
import type { UpgradePrompt } from "../_lib/usage";
import type { Progress } from "../_lib/plan";

export function Card({ title, children, action, className = "" }: { title?: ReactNode; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section className={`rounded-3xl border border-ink/10 bg-white p-5 ${className}`}>
      {(title || action) && <div className="mb-3 flex items-center justify-between gap-3">{title && <h2 className="font-display text-lg font-semibold">{title}</h2>}{action}</div>}
      {children}
    </section>
  );
}

export function ProgressBar({ value, label }: { value: Progress; label: string }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-muted"><span>{label}</span><span>{value.done}/{value.total} steps</span></div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value.percent} className="h-2 overflow-hidden rounded-full bg-ink/10">
        <div className="h-full rounded-full bg-ink transition-all" style={{ width: `${value.percent}%` }} />
      </div>
    </div>
  );
}

/** Deadline in the institution's zone AND the student's zone. */
export function DeadlineText({ deadline, now, viewerTz }: { deadline: Deadline; now: string; viewerTz?: string }) {
  const d = describeDeadline(deadline, viewerTz);
  return (
    <span className="block text-sm">
      <time dateTime={deadline.at} className="font-medium">{d.institution}</time>{" "}
      <span className="text-muted">· {relativeDue(deadline.at, now)}</span>
      {d.local && <span className="block text-xs text-muted">In your time: {d.local}</span>}
    </span>
  );
}

export function UpgradeBanner({ prompt }: { prompt: UpgradePrompt }) {
  return (
    <aside className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-lilac p-4" aria-label={prompt.title}>
      <div><p className="font-semibold">{prompt.title}</p><p className="text-sm text-muted">{prompt.body}</p></div>
      <Link href={prompt.href} className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">See {prompt.plan === "pro" ? "Pro" : "Premium"}</Link>
    </aside>
  );
}

export function UsageMeters({ meters }: { meters: Meter[] }) {
  return (
    <ul className="space-y-3">
      {meters.map((m) => (
        <li key={m.label}>
          <div className="mb-1 flex justify-between text-sm"><span>{m.label}</span>
            <span className="text-muted">{m.unit === "%" ? `${m.remaining}% left` : m.limit === null ? "Fair use" : `${m.remaining} of ${m.limit} left`}</span></div>
          <div role="progressbar" aria-label={`${m.label} used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={m.percent} className="h-2 overflow-hidden rounded-full bg-ink/10">
            <div className={`h-full rounded-full ${m.low ? "bg-warning" : "bg-ink"}`} style={{ width: `${m.percent}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = status === "completed" ? "success" : status === "overdue" ? "danger" : status === "locked" ? "neutral" : status === "current" ? "brand" : "info";
  return <Badge tone={tone}>{status === "current" ? "Next" : status[0].toUpperCase() + status.slice(1)}</Badge>;
}
