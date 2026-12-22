import type { GuideProgram } from "@/contracts";
import type { ClickLogEntry } from "@/app/go/_lib/handoff";
import * as mem from "./memory-store";
import type { ActivityEntry, PortalShare, ShareHistoryItem, StudentEvent, ThreadMessage } from "./memory-store";
export type { ActivityEntry, PortalShare, ShareHistoryItem, StudentEvent, ThreadMessage, ActivityActor } from "./memory-store";

/**
 * Persistence port for state that belongs to the student workspace. Async so a Prisma-backed implementation
 * (prisma-store.ts) and the in-memory fake (memory-store.ts, used by tests and MODULE_*=fake) are interchangeable.
 * `configureStudent(deps)` (configure.ts) picks the implementation; the default is the fake.
 */
export interface StudentPort {
  logPortalClick(userId: string, entry: ClickLogEntry, guideId?: string): Promise<void>;
  clickedEditions(userId: string): Promise<Set<string>>;
  confirmedEditions(userId: string): Promise<Set<string>>;
  setConfirmed(userId: string, editionId: string, added: boolean): Promise<void>;
  saveEvent(userId: string, guideId: string, e: StudentEvent & { timeZone?: string }): Promise<void>;
  listEvents(userId: string): Promise<StudentEvent[]>;
  toggleSaved(userId: string, editionId: string): Promise<boolean>;
  savedEditions(userId: string): Promise<string[]>;
  postStudentMessage(userId: string, body: string): Promise<void>;
  listThread(userId: string): Promise<ThreadMessage[]>;
  unreadAdvisorCount(userId: string): Promise<number>;
  markThreadRead(userId: string): Promise<void>;
  /** Decisions/ranking. In Prisma mode this writes guide_programme; `overlay` is then null (guides reads the rows itself). */
  setPrograms(userId: string, guideId: string, programs: GuideProgram[]): Promise<void>;
  programsOverride(userId: string): Promise<GuideProgram[] | null>;
  // Not persisted yet (no owning table): activity timeline, portal-share metadata, per-reminder channel matrix.
  logActivity(userId: string, e: Omit<ActivityEntry, "id" | "at"> & { at?: string }): Promise<void>;
  listActivity(userId: string): Promise<ActivityEntry[]>;
  recordShare(userId: string, s: PortalShare): Promise<void>;
  recordRevoke(userId: string): Promise<void>;
  currentShare(userId: string, now?: Date | string): Promise<PortalShare | undefined>;
  shareHistory(userId: string): Promise<ShareHistoryItem[]>;
  getMatrix(userId: string): Promise<Record<string, Record<string, boolean>> | undefined>;
  setMatrix(userId: string, m: Record<string, Record<string, boolean>>): Promise<void>;
}

/** Fake: wraps the in-memory state (kept behind globalSingleton). Also the base the Prisma port extends. */
export const memoryPort: StudentPort = {
  async logPortalClick(u, e) { mem.logPortalClick(u, e); },
  async clickedEditions(u) { return mem.clickedEditions(u); },
  async confirmedEditions(u) { return mem.confirmedEditions(u); },
  async setConfirmed(u, id, added) { if (added) mem.confirmAdded(u, id); else mem.unconfirmAdded(u, id); },
  async saveEvent(u, _g, e) { mem.saveEvent(u, e); },
  async listEvents(u) { return mem.listEvents(u); },
  async toggleSaved(u, id) { return mem.toggleSaved(u, id); },
  async savedEditions(u) { return mem.savedEditions(u); },
  async postStudentMessage(u, b) { mem.postStudentMessage(u, b); },
  async listThread(u) { return mem.listThread(u); },
  async unreadAdvisorCount(u) { return mem.unreadAdvisorCount(u); },
  async markThreadRead(u) { mem.markThreadRead(u); },
  async setPrograms(u, _g, p) { mem.setPrograms(u, p); },
  async programsOverride(u) { return mem.programsOverride(u) ?? null; },
  async logActivity(u, e) { mem.logActivity(u, e); },
  async listActivity(u) { return mem.listActivity(u); },
  async recordShare(u, s) { mem.recordShare(u, s); },
  async recordRevoke(u) { mem.recordRevoke(u); },
  async currentShare(u, now) { return mem.currentShare(u, now); },
  async shareHistory(u) { return mem.shareHistory(u); },
  async getMatrix(u) { return mem.getMatrix(u); },
  async setMatrix(u, m) { mem.setMatrix(u, m); },
};

let current: StudentPort = memoryPort;
export const studentPort = (): StudentPort => current;
export function setStudentPort(p: StudentPort) { current = p; }
export function resetStudentPort() { current = memoryPort; mem.resetStudentState(); }
export const resetStudentState = resetStudentPort;

// Facade with the names the pages and actions already use.
export const logPortalClick = (...a: Parameters<StudentPort["logPortalClick"]>) => current.logPortalClick(...a);
export const clickedEditions = (u: string) => current.clickedEditions(u);
export const confirmedEditions = (u: string) => current.confirmedEditions(u);
export const setConfirmed = (u: string, id: string, added: boolean) => current.setConfirmed(u, id, added);
export const saveEvent = (...a: Parameters<StudentPort["saveEvent"]>) => current.saveEvent(...a);
export const listEvents = (u: string) => current.listEvents(u);
export const toggleSaved = (u: string, id: string) => current.toggleSaved(u, id);
export const savedEditions = (u: string) => current.savedEditions(u);
export const postStudentMessage = (u: string, b: string) => current.postStudentMessage(u, b);
export const listThread = (u: string) => current.listThread(u);
export const unreadAdvisorCount = (u: string) => current.unreadAdvisorCount(u);
export const markThreadRead = (u: string) => current.markThreadRead(u);
export const setPrograms = (u: string, g: string, p: GuideProgram[]) => current.setPrograms(u, g, p);
export const programsOverride = (u: string) => current.programsOverride(u);
export const logActivity = (...a: Parameters<StudentPort["logActivity"]>) => current.logActivity(...a);
export const listActivity = (u: string) => current.listActivity(u);
export const recordShare = (u: string, s: PortalShare) => current.recordShare(u, s);
export const recordRevoke = (u: string) => current.recordRevoke(u);
export const currentShare = (u: string, now?: Date | string) => current.currentShare(u, now);
export const shareHistory = (u: string) => current.shareHistory(u);
export const getMatrix = (u: string) => current.getMatrix(u);
export const setMatrix = (u: string, m: Record<string, Record<string, boolean>>) => current.setMatrix(u, m);
