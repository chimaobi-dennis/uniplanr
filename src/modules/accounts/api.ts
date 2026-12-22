import type { Actor, ConsentRecord, ProfilePatch, Role, Session, StudentProfile } from "@/contracts";

export interface AccountsApi {
  getSession(): Promise<Session | null>;
  /** Throws AppError("unauthenticated") when there is no signed-in user. */
  requireUser(): Promise<Actor & { userId: string }>;
  requireRole(...roles: Role[]): Promise<Actor & { userId: string }>;
  /** No signup wall: an anonymous session starts immediately. */
  startAnonymousSession(): Promise<Session>;
  /** Merges profile, guide, saved programmes into the user (nothing is lost). */
  claimSession(anonymousId: string, userId: string): Promise<void>;
  getProfile(actor: Actor): Promise<StudentProfile | null>;
  updateProfile(actor: Actor, patch: ProfilePatch): Promise<StudentProfile>;
  recordConsent(record: ConsentRecord): Promise<void>;
  exportUserData(userId: string): Promise<{ downloadUrl: string }>;
  deleteUser(userId: string): Promise<void>;
}
