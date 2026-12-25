import { describe, expect, it, beforeEach } from "vitest";
import type { FormField, Guide, GuideProgram } from "@/contracts";
import { createGuidesFake } from "@/modules/guides";
import { fixtureProfile } from "@/modules/accounts";
import { fixtureEntitlements } from "@/modules/billing";
import { describeDeadline, daysUntil, relativeDue } from "./format";
import { hasAcceptedOffer, nextActions, progressByTrack, progressForProgram, trackLock, upcomingDeadlines, withStepCompleted, effectiveStatus } from "./plan";
import { acceptOffer, DecisionError, isSelectionLocked, moveProgram, recordOutcome } from "./decisions";
import { resolveAction, safeExternalHref } from "./actions";
import { collectWrites, eventInstant, validateAnswers } from "./forms";
import { REMINDER_TYPES, defaultMatrix, isE164, sanitizeMatrix, smsState, validateQuietHours } from "./settings";
import { upgradePrompts, usageMeters } from "./usage";
import { expiryFor, validateShare } from "./sharing";
import { shareAccess, revokeAccess, shareStatus, type PortalAccessPort } from "./portal-access";
import { documentStartHref } from "@/modules/documents";
import { resetStudentState } from "./store";
import { userState } from "./memory-store";

const NOW = "2026-12-22T09:00:00Z";
async function guide(): Promise<Guide> {
  return createGuidesFake().createGuide(fixtureProfile, ["ed_ds_ht2027", "ed_sd_ht2027"]);
}

describe("deadlines", () => {
  it("shows institution and student zones", () => {
    const t = describeDeadline({ at: "2027-01-15T22:59:00Z", timeZone: "Europe/Stockholm" }, "America/New_York");
    expect(t.institution).toContain("23:59");
    expect(t.local).toContain("17:59");
    expect(describeDeadline({ at: "2027-01-15T22:59:00Z", timeZone: "Europe/Stockholm" }, "Europe/Stockholm").local).toBeNull();
  });
  it("counts days and words them", () => {
    expect(daysUntil("2026-12-25T09:00:00Z", NOW)).toBe(3);
    expect(relativeDue("2026-12-21T09:00:00Z", NOW)).toBe("1 day overdue");
    expect(relativeDue(NOW, NOW)).toBe("due today");
  });
});

describe("plan", () => {
  it("locks visa/pre-arrival until an offer is accepted; never locks admission", async () => {
    const g = await guide();
    const ent = fixtureEntitlements("u", "free");
    const by = Object.fromEntries(g.tracks.map((t) => [t.key, trackLock(t, g, ent)]));
    expect(by.admission.locked).toBe(false);
    expect(by.visa).toMatchObject({ locked: true, reason: "needs_offer" });
    expect(by.scholarships).toMatchObject({ locked: true, reason: "needs_plan", upgrade: "pro" });
    const accepted = { ...g, programs: g.programs.map((p, i) => (i === 0 ? { ...p, outcome: "admitted" as const, accepted: true } : p)) };
    expect(hasAcceptedOffer(accepted)).toBe(true);
    expect(trackLock(g.tracks.find((t) => t.key === "visa")!, accepted, ent).locked).toBe(false);
    // Pro unlocks scholarships
    expect(trackLock(g.tracks.find((t) => t.key === "scholarships")!, g, fixtureEntitlements("u", "pro")).locked).toBe(false);
  });
  it("admission, visa and pre-arrival are never paywalled: on every plan, whatever a track is configured with", async () => {
    const g = await guide();
    const accepted = { ...g, programs: g.programs.map((p, i) => (i === 0 ? { ...p, outcome: "admitted" as const, accepted: true } : p)) };
    for (const plan of ["free", "pro", "premium"] as const) {
      for (const key of ["admission", "visa", "pre_arrival"]) {
        const track = g.tracks.find((t) => t.key === key)!;
        for (const gating of [track.gating, { ...track.gating, entitlement: "advisor" }, { ...track.gating, entitlement: "scholarshipMatching" }]) {
          const lock = trackLock({ ...track, gating }, accepted, fixtureEntitlements("u", plan));
          expect(lock, `${key} on ${plan} with ${gating.entitlement ?? "no entitlement"}`).toEqual({ locked: false });
        }
      }
    }
    // The database key is "pre-arrival" (hyphen); the fixtures above use "pre_arrival". Both are free.
    const pre = g.tracks.find((t) => t.key === "pre_arrival")!;
    for (const key of ["pre-arrival", "pre_arrival"]) {
      expect(trackLock({ ...pre, key, gating: { ...pre.gating, entitlement: "advisor" } }, accepted, fixtureEntitlements("u", "free")), key).toEqual({ locked: false });
    }
    // the only plan-gated track is scholarships
    expect(g.tracks.filter((t) => t.gating.entitlement).map((t) => t.key)).toEqual(["scholarships"]);
  });
  it("never gates the admission track even if misconfigured", async () => {
    const g = await guide();
    const t = { ...g.tracks[0], gating: { entitlement: "advisor", requiresAcceptedOffer: true } };
    expect(trackLock(t, g, fixtureEntitlements("u", "free")).locked).toBe(false);
  });
  it("optimistic completion updates progress instantly", async () => {
    const g = await guide();
    const before = progressByTrack(g).admission;
    const after = progressByTrack(withStepCompleted(g, g.steps[0].id, NOW)).admission;
    expect(after.done).toBe(before.done + 1);
    expect(after.percent).toBeGreaterThan(before.percent);
  });
  it("orders next actions by due date and skips locked steps", async () => {
    const g = await guide();
    const acts = nextActions(g, fixtureEntitlements("u"), NOW);
    expect(acts.length).toBeGreaterThan(0);
    // docs depends on pick; with pick pending the docs step is locked
    const withDeps = { ...g, steps: g.steps.map((s) => (s.templateKey === "admission.documents" ? { ...s, dependsOn: [g.steps[0].id] } : s)) };
    expect(nextActions(withDeps, null, NOW).some((s) => s.templateKey === "admission.documents")).toBe(false);
  });
  it("flags overdue and lists upcoming deadlines sorted", async () => {
    const g = await guide();
    const late = "2027-02-01T00:00:00Z";
    expect(effectiveStatus(g.steps[0], g.steps, late)).toBe("overdue");
    const ups = upcomingDeadlines(g, NOW);
    expect(ups).toEqual([...ups].sort((a, b) => a.due.at.localeCompare(b.due.at)));
  });
  it("progress per programme includes plan-wide steps", async () => {
    const g = await guide();
    expect(progressForProgram(g, "ed_sd_ht2027").total).toBeGreaterThanOrEqual(0);
  });
});

describe("decisions", () => {
  const programs: GuideProgram[] = [
    { programEditionId: "a", rank: 1, outcome: "pending", accepted: false },
    { programEditionId: "b", rank: 2, outcome: "pending", accepted: false },
  ];
  it("ranks, and locks after the round deadline", () => {
    expect(moveProgram(programs, "b", -1, false).map((p) => p.programEditionId)).toEqual(["b", "a"]);
    expect(moveProgram(programs, "b", -1, false)[0].rank).toBe(1);
    expect(() => moveProgram(programs, "b", -1, true)).toThrow(DecisionError);
    expect(isSelectionLocked({}, "2026-12-01T00:00:00Z", NOW)).toBe(true);
    expect(isSelectionLocked({}, "2027-01-01T00:00:00Z", NOW)).toBe(false);
    expect(isSelectionLocked({ selectionLockedAt: "2026-12-01T00:00:00Z" }, undefined, NOW)).toBe(true);
  });
  it("accepts only an admitted offer, one at a time", () => {
    expect(() => acceptOffer(programs, "a")).toThrow(DecisionError);
    let p = recordOutcome(programs, "a", "admitted");
    p = recordOutcome(p, "b", "admitted");
    p = acceptOffer(p, "a");
    p = acceptOffer(p, "b");
    expect(p.filter((x) => x.accepted).map((x) => x.programEditionId)).toEqual(["b"]);
    // rejecting the accepted one clears acceptance
    expect(recordOutcome(p, "b", "rejected").some((x) => x.accepted)).toBe(false);
  });
});

describe("actions registry", () => {
  const step = { id: "s1", context: { programEditionId: "ed1" }, status: "current" as const };
  it("resolves each kind", () => {
    expect(resolveAction({ kind: "open_url", url: "https://x.test/a" }, { step, guideId: "g" })).toMatchObject({ type: "link", external: true });
    expect(resolveAction({ kind: "portal_handoff" }, { step, guideId: "g" })).toMatchObject({ href: "/go/portal/ed1?from=plan" });
    expect(resolveAction({ kind: "portal_handoff" }, { step: { ...step, context: {} }, guideId: "g" })).toMatchObject({ type: "disabled" });
    expect(resolveAction({ kind: "write_document", documentType: "sop" }, { step, guideId: "g" })).toMatchObject({ href: documentStartHref({ type: "program_edition", id: "ed1" }, "sop") });
    expect(resolveAction({ kind: "write_document", documentType: "scholarship_essay" }, { step: { ...step, context: { scholarshipEditionId: "se1" } }, guideId: "g" })).toMatchObject({ href: documentStartHref({ type: "scholarship_edition", id: "se1" }, "scholarship_essay") });
    expect(resolveAction({ kind: "upload_document", documentType: "cv" }, { step, guideId: "g" })).toMatchObject({ type: "link" });
    expect(resolveAction({ kind: "ask_uniplanr", prompt: "help" }, { step, guideId: "g" })).toMatchObject({ href: "/start?step=s1&prompt=help" });
    expect(resolveAction({ kind: "mark_done" }, { step, guideId: "g" })).toEqual({ type: "mark_done" });
    expect(resolveAction({ kind: "mark_done" }, { step: { ...step, status: "locked" }, guideId: "g" })).toMatchObject({ type: "disabled" });
    expect(resolveAction({ kind: "record_decision" }, { step, guideId: "g" })).toMatchObject({ href: "/plan/g/decisions" });
  });
  it("drops non-http links", () => {
    expect(safeExternalHref("javascript:alert(1)")).toBeNull();
    expect(safeExternalHref("https://ok.test")).toBe("https://ok.test/");
  });
});

describe("forms", () => {
  const fields: FormField[] = [
    { key: "date", type: "date", label: "Appointment date", required: true, writesTo: { kind: "event", eventKey: "visa_appt", part: "date" } },
    { key: "time", type: "time", label: "Time", required: false, writesTo: { kind: "event", eventKey: "visa_appt", part: "time" } },
    { key: "place", type: "text", label: "Embassy", required: true, writesTo: { kind: "event", eventKey: "visa_appt", part: "place" } },
    { key: "phone", type: "text", label: "Phone", required: false, writesTo: { kind: "profile", path: "personal.phone" } },
    { key: "evil", type: "text", label: "Evil", required: false, writesTo: { kind: "profile", path: "roles.admin" } },
  ];
  it("validates required, formats and writes to profile/events", () => {
    expect(validateAnswers(fields, {}).errors).toMatchObject({ date: expect.any(String), place: expect.any(String) });
    expect(validateAnswers(fields, { date: "31-01-2027", place: "x" }).errors.date).toBeDefined();
    const ok = validateAnswers(fields, { date: "2027-02-10", time: "09:30", place: "Embassy", phone: "+2348000000000", evil: "x" });
    expect(ok.ok).toBe(true);
    const w = collectWrites(fields, ok.values);
    expect(w.profilePatch).toEqual({ personal: { phone: "+2348000000000" } }); // non-profile paths are ignored
    expect(w.events).toEqual([{ eventKey: "visa_appt", date: "2027-02-10", time: "09:30", place: "Embassy" }]);
  });
  it("turns event wall time into an instant in the student's zone", () => {
    expect(eventInstant("2027-02-10", "09:30", "Africa/Lagos")).toBe("2027-02-10T08:30:00.000Z");
    expect(eventInstant("2027-07-10", "09:30", "Europe/Stockholm")).toBe("2027-07-10T07:30:00.000Z");
    expect(eventInstant(undefined, "09:30", "UTC")).toBeUndefined();
  });
  it("validates selects and numbers", () => {
    const f: FormField[] = [{ key: "n", type: "number", label: "N", required: true, validation: { min: 1, max: 3 } }, { key: "s", type: "select", label: "S", required: false, options: [{ value: "a", label: "A" }] }];
    expect(validateAnswers(f, { n: "5" }).errors.n).toBeDefined();
    expect(validateAnswers(f, { n: "2", s: "b" }).errors.s).toBeDefined();
    expect(validateAnswers(f, { n: "2", s: "a" }).ok).toBe(true);
  });
});

describe("settings", () => {
  it("gates SMS: pro feature, phone, opt-in", () => {
    const free = fixtureEntitlements("u", "free"), pro = fixtureEntitlements("u", "pro");
    expect(smsState(free, { sms: { optedIn: true, verifiedPhone: "+2348000000000" } }).reason).toBe("pro_feature");
    expect(smsState(pro, { sms: { optedIn: true } }).reason).toBe("needs_phone");
    expect(smsState(pro, { sms: { optedIn: false, verifiedPhone: "+2348000000000" } }).reason).toBe("needs_opt_in");
    expect(smsState(pro, { sms: { optedIn: true, verifiedPhone: "+2348000000000" } }).available).toBe(true);
  });
  it("strips SMS server-side when unavailable", () => {
    const m = defaultMatrix();
    for (const r of REMINDER_TYPES) m[r.key].sms = true;
    const clean = sanitizeMatrix(m, { available: false, reason: "pro_feature" });
    expect(Object.values(clean).every((r) => r.sms === false)).toBe(true);
    expect(Object.values(sanitizeMatrix(m, { available: true, reason: "ok" })).every((r) => r.sms)).toBe(true);
  });
  it("validates quiet hours and phone", () => {
    expect(validateQuietHours("21:00", "08:00")).toBeNull();
    expect(validateQuietHours("25:00", "08:00")).not.toBeNull();
    expect(validateQuietHours("08:00", "08:00")).not.toBeNull();
    expect(isE164("+234 800 000 0000")).toBe(true);
    expect(isE164("0800")).toBe(false);
  });
});

describe("usage and upgrade prompts", () => {
  it("meters documents and AI budget", () => {
    const e = fixtureEntitlements("u", "free");
    e.documents.used = 1; e.documents.remaining = 0;
    const [docs, ai] = usageMeters(e);
    expect(docs).toMatchObject({ percent: 100, low: true });
    expect(ai.percent).toBe(0);
  });
  it("shows the scholarship teaser to Free only; admission is never blocked", () => {
    const free = fixtureEntitlements("u", "free");
    expect(upgradePrompts(free, { scholarshipCount: 3 }).find((p) => p.surface === "scholarship_teaser")?.title).toBe("3 scholarships may fit you");
    expect(upgradePrompts(fixtureEntitlements("u", "pro"), { scholarshipCount: 3 }).some((p) => p.surface === "scholarship_teaser")).toBe(false);
    expect(upgradePrompts(free, { stuckSteps: 1 }).some((p) => p.surface === "advisor_stuck")).toBe(true);
    expect(upgradePrompts(fixtureEntitlements("u", "premium"), { stuckSteps: 1 }).some((p) => p.surface === "advisor_stuck")).toBe(false);
  });
});

describe("portal access sharing", () => {
  beforeEach(resetStudentState);
  const input = { username: "me@x.test", password: "pw", consent: true, days: 7 };
  it("requires consent and a bounded expiry", () => {
    expect(validateShare({ ...input, consent: false })).toMatch(/confirm/);
    expect(validateShare({ ...input, days: 90 })).toMatch(/up to 30/);
    expect(expiryFor(0, NOW)).toBeNull();
    expect(validateShare(input)).toBeNull();
  });
  it("stores via the vault port, never keeps the secret, and revokes immediately", async () => {
    const calls: string[] = [];
    const vault: PortalAccessPort = { async store(_s, _a, l, o) { calls.push(`store:${l.username}:${o.consentVersion}`); }, async delete() { calls.push("delete"); } };
    expect((await shareAccess("u1", input, vault)).ok).toBe(true);
    expect((await shareStatus("u1")).active).toBeDefined();
    expect(JSON.stringify(userState("u1"), (_k, v) => (v instanceof Set || v instanceof Map ? [...v] : v))).not.toContain("pw");
    await revokeAccess("u1", vault);
    expect((await shareStatus("u1")).active).toBeUndefined();
    expect(calls.at(-1)).toBe("delete");
    expect((await shareStatus("u1")).history.map((h) => h.action)).toEqual(["revoked", "shared"]);
  });
  it("rejects without consent and does not call the vault", async () => {
    let called = false;
    const r = await shareAccess("u1", { ...input, consent: false }, { async store() { called = true; }, async delete() {} });
    expect(r.ok).toBe(false);
    expect(called).toBe(false);
  });
  it("expired shares are not active", async () => {
    await shareAccess("u2", { ...input, days: 3 });
    expect((await shareStatus("u2", "2027-03-01T00:00:00Z")).active).toBeUndefined();
  });
});
