import type { DataParticipant } from "./types";
import type { Actor, ConsentRecord, Permission, ProfilePatch, Role, Session, StudentProfile } from "@/contracts";

/** What the header and account menu show: who is signed in, and what they may open. Never includes secrets. */
export interface Identity {
  userId: string;
  email: string;
  name: string | null;
  roles: Role[];
  /** Staff whose 2FA is not yet verified in this session are signed in but not admitted. */
  twoFactorVerified: boolean;
  /** Whether the authenticator app has been set up (false: staff still need to finish setup). */
  twoFactorEnabled: boolean;
  /** Set while a staff member is viewing as this person: who, and when the session ends. Drives the always-visible banner. */
  impersonation?: { by: string; expiresAt: string };
}

/** What `can()` (WS-J1) needs about the caller. Always derived from the session, never from request input. */
export interface AccessSubject {
  userId: string;
  roles: Role[];
  permissions: Permission[];
  twoFactorVerified: boolean;
  emailVerified: boolean;
  /** ISO time of the last password / 2FA entry in this session (for "recent login" rules). */
  authenticatedAt: string;
  impersonatedBy?: string;
}

export type LoginResult =
  | { status: "ok"; session: Session }
  | { status: "two_factor_required" }
  | { status: "two_factor_setup_required" };

export interface RegisterInput { email: string; password: string; name?: string; botToken?: string; consents?: { terms: string; privacy: string } }
export interface LoginInput { email: string; password: string; botToken?: string }

/** Public surface of the accounts module (the cookie-aware server API). Wire types only; no framework objects. */
export interface AccountsApi {
  // ---- hooks other modules register (idempotent by name) --------------------------------------------
  /** Chat, billing, documents... register what claim/export/delete must touch. */
  registerParticipant(p: DataParticipant): void;
  /** WS-J1: route permission checks through can(). Without it accounts uses its default role map. */
  setPermissionChecker(fn: (actor: Actor, permission: Permission) => boolean | Promise<boolean>): void;
  /** WS-J1: write audit rows through the hash-chained writer. */
  setAuditWriter(fn: (e: { actorId: string; action: string; target: { type: string; id: string }; before?: unknown; after?: unknown; reason?: string; ip?: string }) => Promise<unknown>): void;

  // ---- sessions --------------------------------------------------------------------------------
  getSession(): Promise<Session | null>;
  /** Throws AppError("unauthenticated") when there is no signed-in user. */
  requireUser(): Promise<Actor & { userId: string }>;
  /** Roles check + (for staff roles) a completed 2FA. Throws unauthenticated/forbidden; details.twoFactorRequired tells the UI to redirect. */
  requireRole(...roles: Role[]): Promise<Actor & { userId: string }>;
  /** The caller as an Actor: the signed-in user, or the guest (a guest session is started on demand). Never throws for guests. */
  requireActor(): Promise<Actor>;
  /** Read-only variant of requireActor() for Server Component renders (cookies cannot be written there): the signed-in user, the existing guest, or null. Never creates a session. */
  peekActor(): Promise<Actor | null>;
  /** Roles + permissions + 2FA state for WS-J1's can(). Null when anonymous. */
  getAccessSubject(): Promise<AccessSubject | null>;
  /** The signed-in person for display (name, email, roles). Null for guests and signed-out visitors. Read-only: safe in Server Component renders. */
  whoAmI(): Promise<Identity | null>;
  /** No signup wall: an anonymous session starts immediately. Idempotent per browser. */
  startAnonymousSession(): Promise<Session>;
  /** Merges profile, conversation and saved programmes into the user (nothing is lost). Idempotent. */
  claimSession(anonymousId: string, userId: string): Promise<void>;

  // ---- credentials -----------------------------------------------------------------------------
  register(input: RegisterInput): Promise<{ status: "verify_email" }>;
  login(input: LoginInput): Promise<LoginResult>;
  /** Called by the OAuth callback (Google) after the provider verified the identity. */
  loginWithOAuth(p: { provider: string; providerAccountId: string; email: string; emailVerified: boolean; name?: string }): Promise<LoginResult>;
  logout(): Promise<void>;
  /** signInAgain: the link was opened outside the browser that registered, so the password set at sign-up was removed and all sessions ended. */
  verifyEmail(token: string): Promise<{ signInAgain: boolean }>;
  resendVerification(email: string): Promise<void>;
  requestPasswordReset(email: string, botToken?: string): Promise<void>;
  resetPassword(token: string, newPassword: string): Promise<void>;
  requestMagicLink(email: string, botToken?: string): Promise<void>;
  consumeMagicLink(token: string): Promise<LoginResult>;
  changePassword(current: string, next: string): Promise<void>;
  /** Requires the current password; the new address must be re-verified before it takes effect. */
  requestEmailChange(newEmail: string, currentPassword: string): Promise<void>;
  confirmEmailChange(token: string): Promise<void>;

  // ---- staff: invites, roles, 2FA, impersonation ---------------------------------------------------
  /** Replaces "create account for student with emailed password". The invitee sets their own password. */
  createInvite(input: { email: string; roles: Role[]; name?: string }): Promise<{ inviteUrl: string }>;
  acceptInvite(token: string, input: { password: string; name?: string }): Promise<LoginResult>;
  /** Mass-assignment guard: a user can never change their own roles; admin roles need roles.grant_admin. */
  setUserRoles(targetUserId: string, roles: Role[], reason: string): Promise<void>;
  beginTwoFactorSetup(): Promise<{ secret: string; otpauthUrl: string }>;
  confirmTwoFactorSetup(code: string): Promise<{ recoveryNote: string }>;
  verifyTwoFactor(code: string): Promise<Session>;
  /** Logged, time-boxed (default 15 min, max 30). The student's own session is untouched. */
  startImpersonation(input: { targetUserId: string; reason: string; ttlMinutes?: number }): Promise<{ session: Session; expiresAt: string }>;
  endImpersonation(): Promise<void>;
  forceLogout(targetUserId: string, reason: string): Promise<void>;

  // ---- profile, consent, phone -------------------------------------------------------------------
  getProfile(actor: Actor): Promise<StudentProfile | null>;
  updateProfile(actor: Actor, patch: ProfilePatch): Promise<StudentProfile>;
  /** Append-only. The user id on the record is ignored: it is taken from the session (guests are recorded against their guest id). */
  recordConsent(record: ConsentRecord): Promise<void>;
  listConsents(): Promise<ConsentRecord[]>;
  addPhone(input: { number: string; country?: string }): Promise<{ e164: string }>;
  verifyPhone(code: string): Promise<void>;
  setSmsConsent(granted: boolean): Promise<void>;

  // ---- privacy -----------------------------------------------------------------------------------
  /** Self, or a caller with users.export. Audit-logged. Includes chat history via registered participants. */
  exportUserData(userId: string): Promise<{ downloadUrl: string }>;
  /** Self (cascading hard delete), or a caller with users.delete. Audit-logged. */
  deleteUser(userId: string): Promise<void>;
}
