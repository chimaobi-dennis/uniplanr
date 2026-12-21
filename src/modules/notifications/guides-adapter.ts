import { isValidTimeZone } from "./time";
import type { ReminderSubject } from "./types";

/** Structural copies of WS-F's guides outputs (GuideDeadline / GuideEvent). TODO(contracts): import from guides index once merged. */
export interface GuideDeadlineLike {
  userId: string;
  stepId: string;
  title: string;
  deadlineAt: string;
  timeZone: string;
  status: "pending" | "done" | "skipped";
  deepLink?: string;
}
export interface GuideEventLike {
  userId: string;
  stepId: string;
  kind: string;
  startsAt: string;
  timeZone: string;
  place?: string;
  title: string;
}
export interface DeadlineChangeLike {
  userId: string;
  stepId: string;
  kind: "deadline" | "event";
  oldAt: string | null;
  newAt: string | null;
}

export function deadlineToSubject(d: GuideDeadlineLike): ReminderSubject | undefined {
  if (!isValidTimeZone(d.timeZone) || Number.isNaN(Date.parse(d.deadlineAt))) return undefined;
  return { id: d.stepId, userId: d.userId, kind: "deadline", title: d.title, at: new Date(d.deadlineAt), timeZone: d.timeZone, done: d.status !== "pending", actionUrl: d.deepLink };
}
export function eventToSubject(e: GuideEventLike): ReminderSubject | undefined {
  if (!isValidTimeZone(e.timeZone) || Number.isNaN(Date.parse(e.startsAt))) return undefined;
  return { id: `${e.stepId}:event`, userId: e.userId, kind: "event", title: e.title, at: new Date(e.startsAt), timeZone: e.timeZone, place: e.place };
}
