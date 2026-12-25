"use server";

import { apis } from "@/app/(student)/_lib/apis";

import { revalidatePath } from "next/cache";
import { AppError, type Guide, type NotificationPreferences, type ProfilePatch } from "@/contracts";
import { failAction } from "./_lib/action-errors";
import { loadStudent, requireStudent, applyOverlay } from "./_lib/context";
import { programsOverride } from "./_lib/store";
import { acceptOffer, isSelectionLocked, moveProgram, recordOutcome, type Outcome } from "./_lib/decisions";
import { collectWrites, eventInstant, mergeDegreePatch, validateAnswers } from "./_lib/forms";
import { matchImpact, type MatchImpact } from "./_lib/impact";
import { revokeAccess, shareAccess, studentVault } from "./_lib/portal-access";
import { REMINDER_TYPES, isE164, normalizePhone, sanitizeMatrix, smsState, validateQuietHours, type ChannelMatrix } from "./_lib/settings";
import { currentShare, setConfirmed, logActivity, markThreadRead, postStudentMessage, saveEvent, setMatrix, setPrograms, toggleSaved } from "./_lib/store";

export type ActionResult<T = unknown> = { ok: true; data?: T } | { ok: false; error: string; fieldErrors?: Record<string, string> };
const fail = failAction;

async function ownGuide(guideId: string, userId: string, actor: { userId: string | null; anonymousId: string | null }): Promise<Guide> {
  const g = await (await apis()).guides.getGuide(actor);
  if (!g || g.id !== guideId) throw new AppError("not_found", "Plan not found.");
  return applyOverlay({ ...g, userId: g.userId ?? userId }, await programsOverride(userId));
}

// ───────────── steps ─────────────
export async function completeStepAction(guideId: string, stepId: string): Promise<ActionResult> {
  try {
    const { userId, actor } = await requireStudent();
    const g = await ownGuide(guideId, userId, actor);
    const step = g.steps.find((s) => s.id === stepId);
    if (!step) throw new AppError("not_found", "Step not found.");
    if (step.status === "locked") throw new AppError("forbidden", "Finish the earlier steps first.");
    await (await apis()).guides.completeStep(guideId, stepId);
    await logActivity(userId, { actor: "student", action: `Completed “${step.title}”` });
    revalidatePath("/dashboard"); revalidatePath(`/plan/${guideId}`);
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function submitFormAction(guideId: string, stepId: string, blockId: string, raw: Record<string, unknown>): Promise<ActionResult> {
  try {
    const { userId, actor } = await requireStudent();
    const g = await ownGuide(guideId, userId, actor);
    const step = g.steps.find((s) => s.id === stepId);
    const block = step?.blocks.find((b) => b.id === blockId);
    if (!step || !block || block.type !== "form") throw new AppError("not_found", "Form not found.");
    const v = validateAnswers(block.fields, raw);
    if (!v.ok) return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: v.errors };
    const writes = collectWrites(block.fields, v.values);
    if (Object.keys(writes.profilePatch).length) {
      const accounts = (await apis()).accounts;
      const patch = mergeDegreePatch(writes.profilePatch as ProfilePatch, await accounts.getProfile(actor));
      if (Object.keys(patch).length) await accounts.updateProfile(actor, patch);
    }
    const tz = g.timeZone;
    for (const e of writes.events) {
      const startsAt = eventInstant(e.date, e.time, tz);
      await saveEvent(userId, guideId, { ...e, startsAt, stepId, title: e.title ?? step.title, timeZone: tz });
      if (startsAt) await (await apis()).notifications.scheduleForDeadline(userId, { type: "event", id: e.eventKey }, { at: startsAt, timeZone: tz, label: step.title });
    }
    if (step.completion.kind === "form_submitted") await (await apis()).guides.completeStep(guideId, stepId, v.values);
    else await logActivity(userId, { actor: "student", action: `Saved answers for “${step.title}”` });
    revalidatePath(`/plan/${guideId}`); revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) { return fail(e); }
}

// ───────────── decisions, ranking, hand-off ─────────────
async function programState(guideId: string) {
  const { userId, actor } = await requireStudent();
  const g = await ownGuide(guideId, userId, actor);
  const programs = g.programs; // already overlaid by loadStudent in pages; re-apply here
  const st = await loadStudent();
  return { userId, g, programs: st.guide?.programs ?? programs };
}

export async function setOutcomeAction(guideId: string, editionId: string, outcome: Outcome): Promise<ActionResult> {
  try {
    const { userId, programs } = await programState(guideId);
    await setPrograms(userId, guideId, recordOutcome(programs, editionId, outcome));
    await logActivity(userId, { actor: "student", action: `Recorded result: ${outcome}`, detail: editionId });
    revalidatePath(`/plan/${guideId}`, "layout"); revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function acceptOfferAction(guideId: string, editionId: string): Promise<ActionResult> {
  try {
    const { userId, programs } = await programState(guideId);
    await setPrograms(userId, guideId, acceptOffer(programs, editionId));
    await logActivity(userId, { actor: "student", action: "Accepted an offer: Visa and Pre-arrival unlocked", detail: editionId });
    revalidatePath(`/plan/${guideId}`, "layout"); revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function moveProgramAction(guideId: string, editionId: string, dir: -1 | 1): Promise<ActionResult> {
  try {
    const { userId, g, programs } = await programState(guideId);
    const cat = (await apis()).catalog;
    const deadlines = (await Promise.all(programs.map((p) => cat.getEdition(p.programEditionId)))).map((v) => v?.edition.deadlines.application?.at).filter((x): x is string => !!x).sort();
    const locked = isSelectionLocked(g, deadlines[0], new Date());
    await setPrograms(userId, guideId, moveProgram(programs, editionId, dir, locked));
    await logActivity(userId, { actor: "student", action: "Changed programme ranking" });
    revalidatePath(`/plan/${guideId}`, "layout");
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function confirmAddedAction(editionId: string, added: boolean): Promise<ActionResult> {
  try {
    const { userId } = await requireStudent();
    await setConfirmed(userId, editionId, added);
    revalidatePath("/plan", "layout");
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function toggleSavedAction(editionId: string): Promise<ActionResult<{ saved: boolean }>> {
  try {
    const { userId } = await requireStudent();
    const saved = await toggleSaved(userId, editionId);
    revalidatePath("/saved");
    return { ok: true, data: { saved } };
  } catch (e) { return fail(e); }
}

// ───────────── profile ─────────────
export async function updateProfileAction(patch: ProfilePatch): Promise<ActionResult<MatchImpact>> {
  try {
    const { userId, actor } = await requireStudent("/profile");
    const accounts = (await apis()).accounts, matching = (await apis()).matching;
    const before = await accounts.getProfile(actor);
    const prev = before ? await matching.matchPrograms(before, { includeClose: true, limit: 50 }) : [];
    const next = await accounts.updateProfile(actor, patch);
    const now = await matching.matchPrograms(next, { includeClose: true, limit: 50 });
    const impact = matchImpact(prev, now);
    await logActivity(userId, { actor: "student", action: "Updated your profile", detail: impact.changed ? "Your matches changed" : undefined });
    revalidatePath("/profile"); revalidatePath("/dashboard");
    return { ok: true, data: impact };
  } catch (e) { return fail(e); }
}

// ───────────── settings ─────────────
export async function saveNotificationSettingsAction(input: { matrix: ChannelMatrix; quietStart: string; quietEnd: string; timeZone?: string }): Promise<ActionResult> {
  try {
    const { userId } = await requireStudent("/settings");
    const q = validateQuietHours(input.quietStart, input.quietEnd);
    if (q) return { ok: false, error: q };
    const notif = (await apis()).notifications;
    const [ent, prefs] = await Promise.all([(await apis()).billing.getEntitlements(userId), notif.getPreferences(userId)]);
    const matrix = sanitizeMatrix(input.matrix, smsState(ent, prefs));
    const anyEmail = REMINDER_TYPES.some((r) => matrix[r.key].email), anyApp = REMINDER_TYPES.some((r) => matrix[r.key].in_app);
    const next: NotificationPreferences = { ...prefs, email: anyEmail, inApp: anyApp, quietHours: { start: input.quietStart, end: input.quietEnd }, timeZone: input.timeZone || prefs.timeZone };
    await notif.setPreferences(next);
    await setMatrix(userId, matrix);
    await logActivity(userId, { actor: "student", action: "Updated notification settings" });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function addPhoneAction(number: string): Promise<ActionResult> {
  try {
    await requireStudent("/settings");
    if (!isE164(number)) return { ok: false, error: "Enter the number with its country code, like +46 70 123 45 67." };
    await (await apis()).accounts.addPhone({ number: normalizePhone(number) });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) { return fail(e); }
}
export async function verifyPhoneAction(code: string): Promise<ActionResult> {
  try {
    await requireStudent("/settings");
    await (await apis()).accounts.verifyPhone(code.trim());
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) { return fail(e); }
}
export async function setSmsConsentAction(granted: boolean): Promise<ActionResult> {
  try {
    const { userId } = await requireStudent("/settings");
    const ent = await (await apis()).billing.getEntitlements(userId);
    if (granted && !ent.channels.sms) return { ok: false, error: "SMS reminders are a Pro feature." };
    await (await apis()).accounts.setSmsConsent(granted);
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function exportDataAction(): Promise<ActionResult<{ downloadUrl: string }>> {
  try { const { userId } = await requireStudent("/settings"); return { ok: true, data: await (await apis()).accounts.exportUserData(userId) }; } catch (e) { return fail(e); }
}
export async function deleteAccountAction(confirmText: string): Promise<ActionResult> {
  try {
    const { userId } = await requireStudent("/settings");
    if (confirmText.trim().toUpperCase() !== "DELETE") return { ok: false, error: "Type DELETE to confirm." };
    await (await apis()).accounts.deleteUser(userId);
    return { ok: true };
  } catch (e) { return fail(e); }
}

// ───────────── advisor thread, inbox, portal access ─────────────
export async function sendAdvisorMessageAction(body: string): Promise<ActionResult> {
  try {
    const { userId } = await requireStudent("/advisor");
    const ent = await (await apis()).billing.getEntitlements(userId);
    if (!ent.features.advisor) return { ok: false, error: "Advisor messages are part of Premium." };
    const text = body.trim();
    if (!text || text.length > 4000) return { ok: false, error: "Write a message up to 4000 characters." };
    await postStudentMessage(userId, text);
    revalidatePath("/advisor");
    return { ok: true };
  } catch (e) { return fail(e); }
}
export async function markAdvisorReadAction(): Promise<ActionResult> {
  try { const { userId } = await requireStudent("/advisor"); await markThreadRead(userId); revalidatePath("/advisor"); return { ok: true }; } catch (e) { return fail(e); }
}
export async function markInboxReadAction(id?: string): Promise<ActionResult> {
  try {
    const { userId } = await requireStudent("/inbox");
    if (id) await (await apis()).notifications.markRead(userId, id); else await (await apis()).notifications.markAllRead(userId);
    revalidatePath("/inbox");
    return { ok: true };
  } catch (e) { return fail(e); }
}

export async function sharePortalAccessAction(input: { username: string; password: string; consent: boolean; days: number }): Promise<ActionResult> {
  try {
    const { userId } = await requireStudent("/settings/portal-access");
    const ent = await (await apis()).billing.getEntitlements(userId);
    if (!ent.features.advisor) return { ok: false, error: "Sharing is for students with an assigned Premium advisor." };
    const { actor } = await requireStudent("/settings/portal-access");
    const guide = await (await apis()).guides.getGuide(actor);
    if (!guide) return { ok: false, error: "Create your plan first, then you can share portal access." };
    let r: Awaited<ReturnType<typeof shareAccess>>;
    try { r = await shareAccess(userId, input, studentVault(guide.id), new Date(), guide.id); }
    catch { return { ok: false, error: "Secure storage is not set up, so nothing was stored. Please contact support." }; } // never echo the cause: it can name key configuration
    if (!r.ok) return { ok: false, error: r.error };
    await (await apis()).accounts.recordConsent({ userId, kind: "portal_access_sharing", version: (await import("./_lib/sharing")).PORTAL_SHARING_CONSENT_VERSION, granted: true, at: new Date().toISOString() });
    revalidatePath("/settings/portal-access");
    return { ok: true };
  } catch (e) { return fail(e); }
}
export async function revokePortalAccessAction(): Promise<ActionResult> {
  try {
    const { userId, actor } = await requireStudent("/settings/portal-access");
    const guide = await (await apis()).guides.getGuide(actor);
    const app = (await currentShare(userId))?.applicationId || guide?.id;
    if (!app) return { ok: true };
    await revokeAccess(userId, studentVault(app), app);
    revalidatePath("/settings/portal-access");
    return { ok: true };
  } catch (e) { return fail(e); }
}
