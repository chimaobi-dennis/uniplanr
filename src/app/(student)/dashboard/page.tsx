import { apis } from "@/app/(student)/_lib/apis";
import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ButtonLink } from "@/components/ui/button";
import { loadEditions, loadStudent } from "../_lib/context";
import { nextActions, progressByTrack, progressForProgram, upcomingDeadlines } from "../_lib/plan";
import { upgradePrompts, usageMeters } from "../_lib/usage";
import { Card, DeadlineText, ProgressBar, UpgradeBanner, UsageMeters } from "../_components/bits";

export const metadata = { title: "Dashboard · Uniplanr" };

export default async function DashboardPage() {
  const ctx = await loadStudent("/dashboard");
  const { guide, profile, entitlements: ent } = ctx;
  if (!guide) {
    return <EmptyState icon={<ClipboardList />} title="Your plan starts in the chat" body="Tell Uniplanr about your studies and it builds your dated plan. Nothing here needs payment." action={<ButtonLink href="/start">Start chatting</ButtonLink>} />;
  }
  const now = new Date().toISOString();
  const editions = await loadEditions(guide);
  const scholarships = profile ? await (await apis()).matching.matchScholarships(profile, ent) : { count: 0, full: null };
  const actions = nextActions(guide, ent, now, 4);
  const deadlines = upcomingDeadlines(guide, now, 6);
  const stuck = guide.steps.filter((s) => s.status === "overdue").length;
  const prompts = upgradePrompts(ent, { scholarshipCount: scholarships.count, stuckSteps: stuck });
  const byTrack = progressByTrack(guide);
  const name = (id?: string) => (id ? editions.get(id)?.program.name : undefined);

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-semibold">Hi{profile?.personal.displayName ? `, ${profile.personal.displayName.split(" ")[0]}` : ""}</h1>
      {prompts.slice(0, 1).map((p) => <UpgradeBanner key={p.surface} prompt={p} />)}
      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Next actions" action={<Link href={`/plan/${guide.id}`} className="text-sm font-semibold underline">Open plan</Link>}>
          {actions.length === 0 ? <p className="text-sm text-muted">You are all caught up.</p> : (
            <ul className="space-y-3">
              {actions.map((s) => (
                <li key={s.id}><Link href={`/plan/${guide.id}/steps/${s.id}`} className="block rounded-2xl bg-ink/[.03] p-3 hover:bg-ink/5">
                  <span className="font-medium">{s.title}</span>
                  {name(s.context.programEditionId) && <span className="block text-xs text-muted">{name(s.context.programEditionId)}</span>}
                  {s.due && <DeadlineText deadline={s.due} now={now} viewerTz={ctx.timeZone} />}
                </Link></li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Upcoming deadlines" action={<Link href={`/plan/${guide.id}?view=timeline`} className="text-sm font-semibold underline">Timeline</Link>}>
          {deadlines.length === 0 ? <p className="text-sm text-muted">No dated steps yet.</p> : (
            <ul className="space-y-3">
              {deadlines.map((d) => (
                <li key={d.stepId} className={d.overdue ? "text-danger" : ""}>
                  <p className="text-sm font-medium">{d.title}{name(d.programEditionId) ? ` · ${name(d.programEditionId)}` : ""}</p>
                  <DeadlineText deadline={d.due} now={now} viewerTz={ctx.timeZone} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Progress by programme">
          <ul className="space-y-4">
            {guide.programs.map((p) => {
              const v = editions.get(p.programEditionId);
              return <li key={p.programEditionId}><ProgressBar value={progressForProgram(guide, p.programEditionId)} label={`${p.rank}. ${v?.program.name ?? "Programme"}${p.accepted ? " (accepted)" : ""}`} /></li>;
            })}
          </ul>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {guide.tracks.map((t) => <ProgressBar key={t.key} value={byTrack[t.key]} label={t.name} />)}
          </div>
        </Card>
        <div className="space-y-6">
          <Card title="Scholarships">
            {ent.features.scholarshipMatching && scholarships.full
              ? <p className="text-sm">{scholarships.count} scholarships fit you. <Link className="font-semibold underline" href={`/plan/${guide.id}?track=scholarships`}>See how to apply</Link></p>
              : <p className="text-sm">{scholarships.count} scholarship{scholarships.count === 1 ? "" : "s"} may fit you. <Link className="font-semibold underline" href="/pricing?from=scholarships">See which with Pro</Link></p>}
          </Card>
          <Card title="Your plan allowance"><UsageMeters meters={usageMeters(ent)} /><p className="mt-3 text-xs text-muted">Your admission plan and deadlines are always free.</p></Card>
        </div>
      </div>
    </div>
  );
}
