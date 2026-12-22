import {
  CryptoError,
  decrypt,
  encrypt,
  parseEnvelope,
  rewrap,
  serializeEnvelope,
  type Keyring,
} from "./envelope";
import { Secret } from "./secret";

/**
 * Portal-access vault (ADMIN_PLAN §3.3a): opt-in, revocable, auto-expiring
 * storage of a student's portal login for their assigned advisor.
 * Only the student and the *currently assigned* advisor can reveal it; support,
 * admin and owner roles cannot. No AI tool or job calls this module.
 * Audit entries never contain the value.
 */

export interface PortalAccessRecord {
  studentId: string;
  applicationId: string;
  /** Serialized envelope; the plaintext never reaches the store. */
  ciphertext: string;
  sharedAt: Date;
  expiresAt: Date;
  /** "student" shared it, or an advisor-created account handed over once. */
  origin: "student" | "advisor_handover";
  oneTime: boolean;
  consentVersion: string;
}

export interface PortalAccessStore {
  get(studentId: string, applicationId: string): Promise<PortalAccessRecord | null>;
  put(record: PortalAccessRecord): Promise<void>;
  delete(studentId: string, applicationId: string): Promise<void>;
  listAll(): Promise<PortalAccessRecord[]>;
}

export class InMemoryPortalAccessStore implements PortalAccessStore {
  private rows = new Map<string, PortalAccessRecord>();
  private k = (s: string, a: string) => `${s}/${a}`;
  async get(s: string, a: string) {
    return this.rows.get(this.k(s, a)) ?? null;
  }
  async put(r: PortalAccessRecord) {
    this.rows.set(this.k(r.studentId, r.applicationId), r);
  }
  async delete(s: string, a: string) {
    this.rows.delete(this.k(s, a));
  }
  async listAll() {
    return [...this.rows.values()];
  }
}

export type VaultAuditAction =
  | "share"
  | "update"
  | "revoke"
  | "reveal"
  | "reveal_denied"
  | "expire"
  | "purge_reassign"
  | "purge_account_deleted";

export interface VaultAuditEvent {
  action: VaultAuditAction;
  actorId: string;
  studentId: string;
  applicationId: string;
  reason?: string;
  at: Date;
}

export interface VaultActor {
  id: string;
  role: "student" | "advisor" | "support" | "admin" | "owner";
  /** Advisor 2FA was satisfied for this request. */
  twoFactorVerified?: boolean;
}

export interface VaultDeps {
  store: PortalAccessStore;
  keyring: Keyring;
  /** Resolves the advisor currently assigned to a student, or null. */
  assignedAdvisorId(studentId: string): Promise<string | null>;
  audit(event: VaultAuditEvent): void | Promise<void>;
  /** Notify the student that their access was revealed. */
  notifyStudentOfReveal?(studentId: string, applicationId: string, advisorId: string): void | Promise<void>;
  now?: () => Date;
}

export class VaultAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VaultAccessError";
  }
}

export interface PortalLogin {
  username: string;
  password: string;
}

const MAX_DAYS = 90;
const ctx = (studentId: string, applicationId: string) => `portal_access:${studentId}:${applicationId}`;

export class PortalVault {
  private now: () => Date;
  constructor(private deps: VaultDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  private async audit(e: Omit<VaultAuditEvent, "at">) {
    await this.deps.audit({ ...e, at: this.now() });
  }

  /** Student shares (or updates) their login. Expiry is capped at 90 days. */
  async share(
    studentId: string,
    applicationId: string,
    login: PortalLogin,
    opts: { expiresAt: Date; consentVersion: string; origin?: "student" | "advisor_handover"; oneTime?: boolean },
  ): Promise<void> {
    const now = this.now();
    const max = new Date(now.getTime() + MAX_DAYS * 86_400_000);
    if (opts.expiresAt <= now) throw new VaultAccessError("Expiry must be in the future");
    const expiresAt = opts.expiresAt > max ? max : opts.expiresAt;
    const existing = await this.deps.store.get(studentId, applicationId);
    const env = encrypt(JSON.stringify(login), ctx(studentId, applicationId), this.deps.keyring);
    await this.deps.store.put({
      studentId,
      applicationId,
      ciphertext: serializeEnvelope(env),
      sharedAt: now,
      expiresAt,
      origin: opts.origin ?? "student",
      oneTime: opts.oneTime ?? false,
      consentVersion: opts.consentVersion,
    });
    await this.audit({ action: existing ? "update" : "share", actorId: studentId, studentId, applicationId });
  }

  /** Revoking deletes the stored value immediately. */
  async revoke(actor: VaultActor, studentId: string, applicationId: string): Promise<void> {
    if (actor.role !== "student" || actor.id !== studentId) {
      await this.audit({ action: "reveal_denied", actorId: actor.id, studentId, applicationId, reason: "revoke by non-owner" });
      throw new VaultAccessError("Only the student can revoke");
    }
    await this.deps.store.delete(studentId, applicationId);
    await this.audit({ action: "revoke", actorId: actor.id, studentId, applicationId });
  }

  /** Reveal for the student or their currently assigned advisor (with 2FA and a reason). */
  async reveal(actor: VaultActor, studentId: string, applicationId: string, reason: string): Promise<PortalLogin & { password: string }> {
    const deny = async (why: string): Promise<never> => {
      await this.audit({ action: "reveal_denied", actorId: actor.id, studentId, applicationId, reason: why });
      throw new VaultAccessError("Access denied");
    };
    const isStudent = actor.role === "student" && actor.id === studentId;
    let isAdvisor = false;
    if (actor.role === "advisor") {
      isAdvisor = (await this.deps.assignedAdvisorId(studentId)) === actor.id;
      if (isAdvisor && !actor.twoFactorVerified) return deny("advisor 2FA required");
      if (isAdvisor && !reason.trim()) return deny("reason required");
    }
    if (!isStudent && !isAdvisor) return deny("not permitted");

    const rec = await this.deps.store.get(studentId, applicationId);
    if (!rec) return deny("no access shared");
    if (rec.expiresAt <= this.now()) {
      await this.deps.store.delete(studentId, applicationId);
      await this.audit({ action: "expire", actorId: "system", studentId, applicationId });
      throw new VaultAccessError("Access expired");
    }
    const plain = decrypt(parseEnvelope(rec.ciphertext), ctx(studentId, applicationId), this.deps.keyring);
    await this.audit({ action: "reveal", actorId: actor.id, studentId, applicationId, reason });
    if (isAdvisor) await this.deps.notifyStudentOfReveal?.(studentId, applicationId, actor.id);
    if (rec.oneTime && isAdvisor === false) {
      // Handover: the student read it once, the stored copy is deleted.
      await this.deps.store.delete(studentId, applicationId);
    }
    return JSON.parse(plain) as PortalLogin;
  }

  /** Same as reveal but returns a redacting Secret for the password. */
  async revealSecret(actor: VaultActor, studentId: string, applicationId: string, reason: string) {
    const l = await this.reveal(actor, studentId, applicationId, reason);
    return { username: l.username, password: new Secret(l.password) };
  }

  /** Sweeper: delete everything past expiry. Returns how many were removed. */
  async expireDue(): Promise<number> {
    const now = this.now();
    let n = 0;
    for (const r of await this.deps.store.listAll()) {
      if (r.expiresAt <= now) {
        await this.deps.store.delete(r.studentId, r.applicationId);
        await this.audit({ action: "expire", actorId: "system", studentId: r.studentId, applicationId: r.applicationId });
        n++;
      }
    }
    return n;
  }

  /** Called when the advisor changes: all shared access for the student is deleted. */
  async purgeForStudent(studentId: string, why: "advisor_reassigned" | "account_deleted"): Promise<number> {
    let n = 0;
    for (const r of await this.deps.store.listAll()) {
      if (r.studentId !== studentId) continue;
      await this.deps.store.delete(studentId, r.applicationId);
      await this.audit({
        action: why === "advisor_reassigned" ? "purge_reassign" : "purge_account_deleted",
        actorId: "system",
        studentId,
        applicationId: r.applicationId,
      });
      n++;
    }
    return n;
  }

  /** Key rotation job: re-wrap all records under the current master key. */
  async rotateKeys(): Promise<number> {
    let n = 0;
    for (const r of await this.deps.store.listAll()) {
      const env = parseEnvelope(r.ciphertext);
      const next = rewrap(env, ctx(r.studentId, r.applicationId), this.deps.keyring);
      if (next !== env) {
        await this.deps.store.put({ ...r, ciphertext: serializeEnvelope(next) });
        n++;
      }
    }
    return n;
  }
}

export { CryptoError };
