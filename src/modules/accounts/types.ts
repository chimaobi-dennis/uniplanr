import type { ConsentRecord, Role } from "@/contracts";

/** Internal records. Repositories map these to/from Prisma rows (WS-A tables: app_user, session, verification_token, guest_session, consent_log, phone_number, user_role, auth_account). */
export type UserStatus = "active" | "suspended" | "deleted";

export interface UserRecord {
  id: string;
  email: string;
  emailVerifiedAt: string | null;
  name: string | null;
  /** bcrypt (legacy `$2y$` accepted) or null for OAuth-only users. */
  passwordHash: string | null;
  status: UserStatus;
  roles: Role[];
  /** Base32 TOTP secret. The real repo stores it encrypted (two_factor_secret_ciphertext) via src/lib/crypto. */
  twoFactorSecret: string | null;
  twoFactorEnabledAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  twoFactorVerified: boolean;
  /** Last password / 2FA entry (WS-J1 "recent login" checks). */
  authenticatedAt: string;
  impersonatorId: string | null;
  revokedAt: string | null;
  createdAt: string;
  ipHash?: string;
}

export interface GuestRecord {
  id: string;
  tokenHash: string;
  claimedByUserId: string | null;
  claimedAt: string | null;
  expiresAt: string;
}

export type TokenPurpose = "email_verify" | "password_reset" | "invite" | "email_change" | "magic_link";
export interface TokenRecord {
  id: string;
  identifier: string; // user id or email
  purpose: TokenPurpose;
  tokenHash: string;
  payload?: Record<string, string>;
  expiresAt: string;
  usedAt: string | null;
}

export interface PhoneRecord {
  id: string;
  userId: string;
  e164: string;
  country: string;
  verifiedAt: string | null;
  codeHash: string | null;
  codeExpiresAt: string | null;
  attempts: number;
  smsConsent: boolean;
  smsConsentAt: string | null;
  optedOutAt: string | null;
}

export interface AuditRow {
  id: string;
  actorId: string | null;
  action: string;
  target: { type: string; id: string };
  at: string;
  detail?: Record<string, unknown>;
}

export type StoredConsent = ConsentRecord & { anonymousId?: string };

/**
 * Data owned by other modules but touched by claim / export / delete (chat history, saved programmes, documents...).
 * Each module registers one participant at start-up so accounts never imports their internals.
 */
export interface DataParticipant {
  name: string;
  /** Move everything the guest created to the user. Must be idempotent. */
  claim?(anonymousId: string, userId: string): Promise<void>;
  /** Return JSON-serialisable data for the GDPR export. */
  export?(userId: string): Promise<unknown>;
  /** Hard-delete the user's data in this module. */
  delete?(userId: string): Promise<void>;
}

export interface Mailer {
  send(msg: { to: string; template: "verify_email" | "account_exists" | "password_reset" | "invite" | "magic_link" | "email_change" | "account_deleted"; data: Record<string, string> }): Promise<void>;
}
export interface SmsSender {
  send(to: string, text: string): Promise<void>;
}
export interface BotCheck {
  /** Verify a Turnstile/reCAPTCHA token. Implementations live behind this interface. */
  verify(token: string | undefined, ip?: string): Promise<boolean>;
}
