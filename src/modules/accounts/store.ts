import type { StudentProfile } from "@/contracts";
import type { AuditRow, GuestRecord, PhoneRecord, SessionRecord, StoredConsent, TokenRecord, UserRecord } from "./types";

/** Repository port. `memory-store.ts` is the in-memory implementation; the Prisma one follows WS-A's schema. */
export interface AccountsStore {
  /** True for database-backed stores: ids must be UUIDs, so the e2e cookie hook provisions real users instead of `e2e_<role>` ids. */
  persistent?: true;
  users: {
    byId(id: string): Promise<UserRecord | null>;
    byEmail(email: string): Promise<UserRecord | null>;
    save(u: UserRecord): Promise<void>;
    /**
     * Atomically store `secret` as the user's pending two-factor secret unless one is already stored or two-factor is already on,
     * and return the secret that is now stored (the existing one when another request got there first). Concurrent renders of the
     * setup page must all show the same key.
     */
    claimTwoFactorSecret(id: string, secret: string): Promise<string | null>;
    remove(id: string): Promise<void>;
  };
  sessions: {
    byTokenHash(h: string): Promise<SessionRecord | null>;
    save(s: SessionRecord): Promise<void>;
    revokeForUser(userId: string): Promise<void>;
    removeForUser(userId: string): Promise<void>;
  };
  guests: {
    byTokenHash(h: string): Promise<GuestRecord | null>;
    byId(id: string): Promise<GuestRecord | null>;
    save(g: GuestRecord): Promise<void>;
  };
  tokens: {
    byHash(h: string): Promise<TokenRecord | null>;
    save(t: TokenRecord): Promise<void>;
    removeForIdentifier(identifier: string): Promise<void>;
  };
  phones: {
    byUser(userId: string): Promise<PhoneRecord | null>;
    byE164(e164: string): Promise<PhoneRecord | null>;
    save(p: PhoneRecord): Promise<void>;
    removeForUser(userId: string): Promise<void>;
  };
  consents: {
    append(c: StoredConsent): Promise<void>;
    forUser(userId: string): Promise<StoredConsent[]>;
    /** Delete personal link but keep anonymised proof of consent (legal basis). */
    anonymiseForUser(userId: string): Promise<void>;
  };
  profiles: {
    /** Active profile for a user or guest key (one active row per owner; history kept). */
    active(ownerKey: string): Promise<StudentProfile | null>;
    history(ownerKey: string): Promise<StudentProfile[]>;
    put(ownerKey: string, p: StudentProfile): Promise<void>;
    moveOwner(fromKey: string, toKey: string, toUserId: string): Promise<void>;
    removeOwner(ownerKey: string): Promise<void>;
  };
  audit: {
    append(row: AuditRow): Promise<void>;
    all(): Promise<AuditRow[]>;
  };
}
