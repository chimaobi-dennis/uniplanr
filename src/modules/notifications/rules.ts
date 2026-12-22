import { DAY_MS, DEFAULT_LIFECYCLE_EXTRA, type LifecycleExtra, type OffsetRuleConfig } from "./config";
import { daysUntil, formatLocal, isoWeekKey } from "./time";
import type { Reminder, ReminderSubject, UserActivityContext } from "./types";

export type Candidate = Omit<Reminder, "id" | "status">;

const iso = (d: Date) => d.toISOString();
const dateKey = (d: Date) => iso(d).slice(0, 10);

function mk(rule: OffsetRuleConfig, userId: string, periodKey: string, scheduledAt: Date, extra: Partial<Candidate> = {}): Candidate {
  return {
    userId,
    ruleKey: rule.key,
    periodKey,
    scheduledAt,
    templateKey: rule.templateKey,
    category: rule.category,
    priority: rule.priority,
    inboxType: rule.inboxType,
    smsWorthy: rule.smsWorthy,
    vars: {},
    ...extra,
  };
}

/** Reminders for one deadline or event. periodKey embeds the instant so a changed date yields new keys. */
export function subjectCandidates(subject: ReminderSubject, rules: Record<string, OffsetRuleConfig>, now: Date): Candidate[] {
  if (subject.done) return [];
  const out: Candidate[] = [];
  const keys = subject.kind === "deadline" ? ["deadline.before", "deadline.overdue"] : ["event.before"];
  for (const k of keys) {
    const rule = rules[k];
    if (!rule?.enabled) continue;
    for (const off of rule.offsetsDays) {
      const at = new Date(subject.at.getTime() + off * DAY_MS);
      if (at.getTime() < now.getTime() - rule.catchUpMs) continue; // too stale: never send late
      out.push(
        mk(rule, subject.userId, `${subject.id}:${subject.at.getTime()}:${off}`, at, {
          subjectId: subject.id,
          vars: { title: subject.title, dueAt: iso(subject.at), dueLocal: formatLocal(subject.at, subject.timeZone), timeZone: subject.timeZone, offsetDays: off, place: subject.place ?? "" },
          actionUrl: subject.actionUrl,
          actionLabel: "Open step",
          relatedType: "step",
          relatedId: subject.id,
        }),
      );
    }
  }
  return out;
}

/** Template vars that depend on send time (days left) are filled in by the dispatcher using this. */
export function liveVars(r: Reminder, now: Date): Record<string, string | number> {
  const v = { ...r.vars };
  if (typeof v.dueAt === "string" && typeof v.timeZone === "string") {
    const d = daysUntil(new Date(v.dueAt), now, v.timeZone);
    v.daysLeft = Math.max(d, 0);
    v.daysOverdue = Math.max(-d, 0);
  }
  return v;
}

function offsetCandidates(rule: OffsetRuleConfig | undefined, ctx: { userId: string; anchor: Date; episode: string }, now: Date, vars: Record<string, string | number> = {}): Candidate[] {
  if (!rule?.enabled) return [];
  const out: Candidate[] = [];
  for (const d of rule.offsetsDays) {
    const at = new Date(ctx.anchor.getTime() + d * DAY_MS);
    if (at > now) continue; // lifecycle rules are evaluated when due
    if (at.getTime() < now.getTime() - rule.catchUpMs) continue;
    out.push(mk(rule, ctx.userId, `${ctx.episode}:d${d}`, at, { vars: { ...vars, day: d } }));
  }
  return out;
}

/** Evaluate every lifecycle rule for one user at `now`. Pure; idempotency is enforced by the store. */
export function lifecycleCandidates(
  u: UserActivityContext,
  rules: Record<string, OffsetRuleConfig>,
  now: Date,
  extra: LifecycleExtra = DEFAULT_LIFECYCLE_EXTRA,
): Candidate[] {
  const out: Candidate[] = [];
  const signup = dateKey(u.signedUpAt);

  if (!u.emailVerified) out.push(...offsetCandidates(rules.verification, { userId: u.userId, anchor: u.signedUpAt, episode: signup }, now));
  out.push(...offsetCandidates(rules.welcome, { userId: u.userId, anchor: u.signedUpAt, episode: signup }, now));

  const pc = rules.profile_completion;
  if (pc?.enabled && !u.profileComplete) {
    for (let i = 0; i < extra.profileMax; i++) {
      const days = extra.profileStartDays + i * extra.profileEveryDays;
      const at = new Date(u.signedUpAt.getTime() + days * DAY_MS);
      if (at > now || at.getTime() < now.getTime() - pc.catchUpMs) continue;
      out.push(mk(pc, u.userId, `${signup}:n${i + 1}`, at, { vars: { attempt: i + 1 } }));
    }
  }

  const reco = rules.recommendations;
  if (reco?.enabled && u.lastProgrammeViewedAt && u.lastActiveAt) {
    const activeRecently = now.getTime() - u.lastActiveAt.getTime() <= extra.recoActiveWithinDays * DAY_MS;
    const gapOk = !u.lastRecommendationAt || now.getTime() - u.lastRecommendationAt.getTime() >= extra.recoMinGapDays * DAY_MS;
    if (activeRecently && gapOk) out.push(mk(reco, u.userId, isoWeekKey(now), now));
  }

  if (u.abandonedAt) out.push(...offsetCandidates(rules.abandonment, { userId: u.userId, anchor: u.abandonedAt, episode: dateKey(u.abandonedAt) }, now));
  if (u.paymentPendingSince) out.push(...offsetCandidates(rules.payment, { userId: u.userId, anchor: u.paymentPendingSince, episode: dateKey(u.paymentPendingSince) }, now));
  if (u.lastActiveAt) out.push(...offsetCandidates(rules.reactivation, { userId: u.userId, anchor: u.lastActiveAt, episode: dateKey(u.lastActiveAt) }, now));
  return out;
}
