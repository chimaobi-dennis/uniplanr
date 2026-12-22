import { beforeAll, describe, expect, it } from "vitest";
import { defaultRules, DAY_MS } from "../config";
import { lifecycleCandidates, subjectCandidates } from "../rules";
import { daysUntil, isQuiet, nextAllowed } from "../time";
import type { ReminderSubject, UserActivityContext } from "../types";
import { createNotificationsHarness } from "../harness";

const rules = defaultRules();
const T0 = new Date("2026-01-01T12:00:00Z");
const at = (days: number, h = 0) => new Date(T0.getTime() + days * DAY_MS + h * 3_600_000);
const subject = (over: Partial<ReminderSubject> = {}): ReminderSubject => ({ id: "step1", userId: "u1", kind: "deadline", title: "Submit application", at: at(60), timeZone: "Europe/Stockholm", ...over });

describe("deadline rules", () => {
  it("schedules 30/14/7/3/1 days before and +1/+3/+7 after", async () => {
    const c = subjectCandidates(subject(), rules, T0);
    const offs = c.map((x) => x.vars.offsetDays).sort((a, b) => Number(a) - Number(b));
    expect(offs).toEqual([-30, -14, -7, -3, -1, 1, 3, 7]);
  });
  it("skips reminders whose time has already passed (never sends stale)", async () => {
    const c = subjectCandidates(subject({ at: at(5) }), rules, T0);
    expect(c.map((x) => x.vars.offsetDays).sort()).toEqual([-1, -3, 1, 3, 7].sort());
  });
  it("completed subjects get nothing", () => expect(subjectCandidates(subject({ done: true }), rules, T0)).toHaveLength(0));
  it("event dates use their own rule (visa appointment)", async () => {
    const c = subjectCandidates(subject({ kind: "event", id: "visa" }), rules, T0);
    expect(c.every((x) => x.ruleKey === "event.before")).toBe(true);
    expect(c.length).toBe(4);
  });
  it("disabled rule produces nothing; offsets are configurable", async () => {
    const r = { ...rules, "deadline.before": { ...rules["deadline.before"]!, offsetsDays: [-2], enabled: true }, "deadline.overdue": { ...rules["deadline.overdue"]!, enabled: false } };
    expect(subjectCandidates(subject(), r, T0).map((x) => x.vars.offsetDays)).toEqual([-2]);
  });
});

async function simulate(u: UserActivityContext, days: number) {
  const h = createNotificationsHarness(T0);
  for (let i = 0; i <= days * 2; i++) {
    h.setNow(at(0, i * 12));
    await h.service.planLifecycle(u, h.now());
  }
  const by: Record<string, number> = {};
  for (const r of await h.service.reminders.list()) by[r.ruleKey] = (by[r.ruleKey] ?? 0) + 1;
  return by;
}

describe("lifecycle cadences (legacy parity)", () => {
  const base: UserActivityContext = { userId: "u1", signedUpAt: T0, emailVerified: false, profileComplete: false, lastActiveAt: T0, abandonedAt: T0, paymentPendingSince: T0 };
  let by: Record<string, number> = {};
  beforeAll(async () => {
    by = await simulate(base, 40);
  });
  it("verification days 1-9 and 14", () => expect(by.verification).toBe(10));
  it("welcome 1/3/7", () => expect(by.welcome).toBe(3));
  it("profile completion max 3 (after 2 days, every 3)", () => expect(by.profile_completion).toBe(3));
  it("abandonment 1/3/7", () => expect(by.abandonment).toBe(3));
  it("payment 2/5/10", () => expect(by.payment).toBe(3));
  it("reactivation 14/30", () => expect(by.reactivation).toBe(2));
  it("verified/complete users get no verification/profile reminders", async () => {
    const b = await simulate({ ...base, emailVerified: true, profileComplete: true }, 20);
    expect(b.verification).toBeUndefined();
    expect(b.profile_completion).toBeUndefined();
  });
  it("profile completion timing: first at day 2", async () => {
    const c = lifecycleCandidates({ ...base, abandonedAt: undefined, paymentPendingSince: undefined }, rules, at(2, 1));
    expect(c.filter((x) => x.ruleKey === "profile_completion")).toHaveLength(1);
    expect(lifecycleCandidates(base, rules, at(1, 1)).filter((x) => x.ruleKey === "profile_completion")).toHaveLength(0);
  });
  it("re-running the same evaluation is idempotent", async () => {
    const h = createNotificationsHarness(at(1, 1));
    expect(await h.service.planLifecycle(base, h.now())).toBeGreaterThan(0);
    expect(await h.service.planLifecycle(base, h.now())).toBe(0);
  });
});

describe("weekly recommendations", () => {
  const now = at(30);
  const u = (o: Partial<UserActivityContext>): UserActivityContext => ({ userId: "u", signedUpAt: at(-60), emailVerified: true, profileComplete: true, lastProgrammeViewedAt: at(28), lastActiveAt: at(29), lastRecommendationAt: at(14), ...o });
  const n = (x: UserActivityContext) => lifecycleCandidates(x, rules, now).filter((c) => c.ruleKey === "recommendations").length;
  it("sends when viewed, active within 7 days, 14+ days since last", () => expect(n(u({}))).toBe(1));
  it("not when sent less than 14 days ago", () => expect(n(u({ lastRecommendationAt: at(20) }))).toBe(0));
  it("not when inactive for more than 7 days", () => expect(n(u({ lastActiveAt: at(20) }))).toBe(0));
  it("not when never viewed a programme", () => expect(n(u({ lastProgrammeViewedAt: undefined }))).toBe(0));
});

describe("time zones", () => {
  it("quiet hours follow the student's zone", async () => {
    const d = new Date("2026-01-01T22:30:00Z"); // 23:30 Lagos, 17:30 New York
    expect(isQuiet(d, "Africa/Lagos", { startHour: 21, endHour: 8 })).toBe(true);
    expect(isQuiet(d, "America/New_York", { startHour: 21, endHour: 8 })).toBe(false);
  });
  it("nextAllowed lands exactly at the end of quiet hours", async () => {
    expect(nextAllowed(new Date("2026-01-01T22:30:00Z"), "Africa/Lagos", { startHour: 21, endHour: 8 }).toISOString()).toBe("2026-01-02T07:00:00.000Z");
  });
  it("daysUntil counts calendar days in the deadline zone", async () => {
    expect(daysUntil(new Date("2026-01-10T22:00:00Z"), new Date("2026-01-09T12:00:00Z"), "Asia/Tokyo")).toBe(2); // Jan 11 07:00 JST vs Jan 9
  });
});
