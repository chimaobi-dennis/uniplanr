import type { GuideProgram } from "@/contracts";
import type { ClickLogEntry } from "@/app/go/_lib/handoff";
import { globalSingleton } from "@/modules/_shared/singleton";

/**
 * Student-workspace state that no module API covers yet (see docs/workstreams/status/WS-I.md → Asks).
 * In-memory, per process, keyed by user id. Swap each port for the owning module when it ships:
 *   decisions/ranking → guides, click log → analytics/guides, thread → accounts/advisor, activity → admin audit,
 *   events → notifications, portal access → billing vault service, saved → catalog/accounts.
 */
export type ActivityActor = "student" | "advisor" | "system";
export interface ActivityEntry { id: string; at: string; actor: ActivityActor; actorName?: string; action: string; detail?: string }
export interface ThreadMessage { id: string; at: string; from: "student" | "advisor"; body: string; readByStudent: boolean }
export interface StudentEvent { eventKey: string; startsAt?: string; date?: string; time?: string; place?: string; title?: string; stepId?: string }
export interface PortalShare { applicationId: string; sharedAt: string; expiresAt: string; consentVersion: string; revokedAt?: string }
export interface ShareHistoryItem { at: string; action: "shared" | "revoked" | "expired" | "revealed_by_advisor"; by: "student" | "advisor" | "system" }

interface UserState {
  programs?: GuideProgram[];
  clicks: ClickLogEntry[];
  confirmed: Set<string>;
  events: Map<string, StudentEvent>;
  activity: ActivityEntry[];
  thread: ThreadMessage[];
  share?: PortalShare;
  shareHistory: ShareHistoryItem[];
  saved: Set<string>;
  matrix?: Record<string, Record<string, boolean>>;
}

const all = globalSingleton("student.state", () => new Map<string, UserState>());
const counter = globalSingleton("student.seq", () => ({ n: 0 }));
const nextId = (p: string) => `${p}_${++counter.n}_${Date.now().toString(36)}`;

export function userState(userId: string): UserState {
  let s = all.get(userId);
  if (!s) {
    s = { clicks: [], confirmed: new Set(), events: new Map(), activity: [], thread: [], shareHistory: [], saved: new Set() };
    all.set(userId, s);
  }
  return s;
}
export function resetStudentState() { all.clear(); }

export function logActivity(userId: string, e: Omit<ActivityEntry, "id" | "at"> & { at?: string }) {
  const s = userState(userId);
  s.activity.unshift({ id: nextId("act"), at: e.at ?? new Date().toISOString(), actor: e.actor, actorName: e.actorName, action: e.action, detail: e.detail });
}
export const listActivity = (userId: string) => userState(userId).activity;

export function logPortalClick(userId: string, entry: ClickLogEntry) {
  userState(userId).clicks.push(entry);
  logActivity(userId, { actor: "student", action: "Opened the portal to add a programme", detail: entry.editionId, at: entry.at });
}
export const clickedEditions = (userId: string) => new Set(userState(userId).clicks.map((c) => c.editionId));
export const confirmedEditions = (userId: string) => userState(userId).confirmed;
export function confirmAdded(userId: string, editionId: string) {
  userState(userId).confirmed.add(editionId);
  logActivity(userId, { actor: "student", action: "Confirmed a programme was added on the portal", detail: editionId });
}
export function unconfirmAdded(userId: string, editionId: string) { userState(userId).confirmed.delete(editionId); }

export function saveEvent(userId: string, e: StudentEvent) {
  userState(userId).events.set(e.eventKey, e);
  logActivity(userId, { actor: "student", action: `Saved ${e.title ?? e.eventKey}`, detail: e.startsAt ?? e.date });
}
export const listEvents = (userId: string) => [...userState(userId).events.values()];

export function toggleSaved(userId: string, editionId: string): boolean {
  const s = userState(userId).saved;
  if (s.delete(editionId)) return false;
  s.add(editionId);
  return true;
}
export const savedEditions = (userId: string) => [...userState(userId).saved];

// ---- advisor thread (Premium) ----
export function postStudentMessage(userId: string, body: string): ThreadMessage {
  const m: ThreadMessage = { id: nextId("msg"), at: new Date().toISOString(), from: "student", body, readByStudent: true };
  userState(userId).thread.push(m);
  return m;
}
export function receiveAdvisorMessage(userId: string, body: string, at = new Date().toISOString()): ThreadMessage {
  const m: ThreadMessage = { id: nextId("msg"), at, from: "advisor", body, readByStudent: false };
  userState(userId).thread.push(m);
  return m;
}
export const listThread = (userId: string) => userState(userId).thread;
export const unreadAdvisorCount = (userId: string) => userState(userId).thread.filter((m) => m.from === "advisor" && !m.readByStudent).length;
export function markThreadRead(userId: string) { userState(userId).thread.forEach((m) => { if (m.from === "advisor") m.readByStudent = true; }); }

// ---- portal access sharing (metadata only; the secret never touches this file) ----
export function recordShare(userId: string, share: PortalShare) {
  const s = userState(userId);
  s.share = share;
  s.shareHistory.unshift({ at: share.sharedAt, action: "shared", by: "student" });
  logActivity(userId, { actor: "student", action: "Shared portal access with your advisor", detail: `until ${share.expiresAt.slice(0, 10)}` });
}
export function recordRevoke(userId: string) {
  const s = userState(userId);
  if (!s.share) return;
  const at = new Date().toISOString();
  s.share = { ...s.share, revokedAt: at };
  s.shareHistory.unshift({ at, action: "revoked", by: "student" });
  logActivity(userId, { actor: "student", action: "Revoked portal access (stored value deleted)" });
}
export function currentShare(userId: string, now: Date | string = new Date()): PortalShare | undefined {
  const sh = userState(userId).share;
  if (!sh || sh.revokedAt) return undefined;
  return new Date(sh.expiresAt) > new Date(now) ? sh : undefined;
}
export const shareHistory = (userId: string) => userState(userId).shareHistory;

export function setPrograms(userId: string, programs: GuideProgram[]) { userState(userId).programs = programs; }
export const programsOverride = (userId: string) => userState(userId).programs;

/** Per-reminder-type channel choices (the contract only has global channel flags; see Asks). */
export const getMatrix = (userId: string) => userState(userId).matrix;
export function setMatrix(userId: string, m: Record<string, Record<string, boolean>>) { userState(userId).matrix = m; }
