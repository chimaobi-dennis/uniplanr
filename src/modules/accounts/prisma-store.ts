import { Prisma as PrismaNs, type Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { StudentProfile } from "@/contracts";
import { noSecretBox, type SecretBox } from "./secret-box";
import type { AccountsStore } from "./store";
import type { AuditRow, GuestRecord, PhoneRecord, SessionRecord, StoredConsent, TokenPurpose, TokenRecord, UserRecord } from "./types";
import type { Role } from "@/contracts";

/** Repositories on the real schema (`uniplanr`, schema v2). The in-memory store stays for tests and fakes. */
type Db = PrismaClient;
type Tx = Prisma.TransactionClient;

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
const date = (s: string | null | undefined): Date | null => (s ? new Date(s) : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (s: string | null | undefined): string | null => (s && UUID.test(s) ? s : null);
const DEGREE = new Set(["bachelor", "master", "doctoral", "other"]);

export function createPrismaStore(db: Db, opts: { secretBox?: SecretBox } = {}): AccountsStore {
  const box = opts.secretBox ?? noSecretBox;

  const toUser = (r: Prisma.UserGetPayload<{ include: { userRoles: { include: { role: true } } } }>): UserRecord => ({
    id: r.id, email: r.email, emailVerifiedAt: iso(r.emailVerifiedAt), name: r.name, passwordHash: r.passwordHash,
    status: r.status === "suspended" ? "suspended" : r.status === "inactive" ? "deleted" : "active",
    roles: r.userRoles.map((x) => x.role.key as Role),
    twoFactorSecret: r.twoFactorSecretCiphertext ? box.open(r.twoFactorSecretCiphertext, `totp:${r.id}`) : null,
    twoFactorEnabledAt: iso(r.twoFactorEnabledAt), lastLoginAt: iso(r.lastLoginAt), createdAt: r.createdAt.toISOString(),
  });
  const userInclude = { userRoles: { include: { role: true } } } as const;

  const toSession = (r: Prisma.SessionGetPayload<object>): SessionRecord => ({
    id: r.id, userId: r.userId, tokenHash: r.tokenHash, expiresAt: r.expiresAt.toISOString(), twoFactorVerified: r.twoFactorVerified,
    authenticatedAt: r.authenticatedAt.toISOString(), impersonatorId: r.impersonatorId, revokedAt: iso(r.revokedAt), createdAt: r.createdAt.toISOString(),
    ...(r.ipHash ? { ipHash: r.ipHash } : {}),
  });
  const toToken = (r: Prisma.VerificationTokenGetPayload<object>): TokenRecord => ({
    id: r.id, identifier: r.identifier, purpose: r.purpose as TokenPurpose, tokenHash: r.tokenHash,
    ...(r.payload ? { payload: r.payload as Record<string, string> } : {}), expiresAt: r.expiresAt.toISOString(), usedAt: iso(r.usedAt),
  });
  const toPhone = (r: Prisma.PhoneNumberGetPayload<object>): PhoneRecord => ({
    id: r.id, userId: r.userId, e164: r.e164, country: r.country, verifiedAt: iso(r.verifiedAt), codeHash: r.verificationCodeHash,
    codeExpiresAt: iso(r.verificationExpiresAt), attempts: r.verificationAttempts, smsConsent: r.smsConsent, smsConsentAt: iso(r.smsConsentAt), optedOutAt: iso(r.optedOutAt),
  });
  const toProfile = (r: Prisma.StudentProfileGetPayload<object>): StudentProfile => {
    const body = r.data as unknown as Omit<StudentProfile, "id" | "userId" | "anonymousId" | "version">;
    return { ...(body as object), id: r.id, userId: r.userId, anonymousId: null, version: r.version } as StudentProfile;
  };

  async function setRoles(tx: Tx, userId: string, roles: readonly Role[]) {
    const rows = await tx.role.findMany({ where: { key: { in: [...roles] } } });
    const missing = roles.filter((k) => !rows.some((r) => r.key === k));
    if (missing.length) throw new Error(`Unknown role(s): ${missing.join(", ")}`);
    await tx.userRole.deleteMany({ where: { userId, roleId: { notIn: rows.map((r) => r.id) } } });
    for (const r of rows) await tx.userRole.upsert({ where: { userId_roleId: { userId, roleId: r.id } }, update: {}, create: { userId, roleId: r.id } });
  }

  return {
    persistent: true,
    users: {
      async byId(id) {
        if (!UUID.test(id)) return null;
        const r = await db.user.findUnique({ where: { id }, include: userInclude });
        return r ? toUser(r) : null;
      },
      async byEmail(email) {
        const r = await db.user.findFirst({ where: { email: { equals: email.trim(), mode: "insensitive" } }, include: userInclude });
        return r ? toUser(r) : null;
      },
      async save(u) {
        const data = {
          email: u.email.toLowerCase(), emailVerifiedAt: date(u.emailVerifiedAt), name: u.name, passwordHash: u.passwordHash,
          status: (u.status === "suspended" ? "suspended" : u.status === "deleted" ? "inactive" : "active") as "active" | "suspended" | "inactive",
          twoFactorSecretCiphertext: u.twoFactorSecret ? (Buffer.from(box.seal(u.twoFactorSecret, `totp:${u.id}`)) as Uint8Array<ArrayBuffer>) : null,
          twoFactorKeyId: u.twoFactorSecret ? box.keyId : null, twoFactorEnabledAt: date(u.twoFactorEnabledAt), lastLoginAt: date(u.lastLoginAt),
        };
        await db.$transaction(async (tx) => {
          await tx.user.upsert({ where: { id: u.id }, update: data, create: { id: u.id, ...data, createdAt: new Date(u.createdAt) } });
          await setRoles(tx, u.id, u.roles);
        });
      },
      async claimTwoFactorSecret(id, secret) {
        if (!UUID.test(id)) return null;
        // One conditional UPDATE: only the first of several concurrent requests wins; everyone then reads the stored value.
        await db.user.updateMany({ where: { id, twoFactorSecretCiphertext: null, twoFactorEnabledAt: null }, data: { twoFactorSecretCiphertext: Buffer.from(box.seal(secret, `totp:${id}`)) as Uint8Array<ArrayBuffer>, twoFactorKeyId: box.keyId } });
        const r = await db.user.findUnique({ where: { id }, select: { twoFactorSecretCiphertext: true } });
        return r?.twoFactorSecretCiphertext ? box.open(r.twoFactorSecretCiphertext, `totp:${id}`) : null;
      },
      async remove(id) { await db.user.deleteMany({ where: { id } }); },
    },
    sessions: {
      async byTokenHash(h) { const r = await db.session.findUnique({ where: { tokenHash: h } }); return r ? toSession(r) : null; },
      async save(s) {
        const data = { userId: s.userId, authenticatedAt: new Date(s.authenticatedAt), tokenHash: s.tokenHash, expiresAt: new Date(s.expiresAt), twoFactorVerified: s.twoFactorVerified, impersonatorId: uuidOrNull(s.impersonatorId), revokedAt: date(s.revokedAt), ipHash: s.ipHash ?? null };
        await db.session.upsert({ where: { id: s.id }, update: data, create: { id: s.id, ...data, createdAt: new Date(s.createdAt) } });
      },
      async revokeForUser(userId) { await db.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }); },
      async removeForUser(userId) { await db.session.deleteMany({ where: { userId } }); },
    },
    guests: {
      async byTokenHash(h) { const r = await db.guestSession.findUnique({ where: { tokenHash: h } }); return r ? toGuest(r) : null; },
      async byId(id) { if (!UUID.test(id)) return null; const r = await db.guestSession.findUnique({ where: { id } }); return r ? toGuest(r) : null; },
      async save(g) {
        const data = { tokenHash: g.tokenHash, claimedByUserId: g.claimedByUserId, claimedAt: date(g.claimedAt), expiresAt: new Date(g.expiresAt) };
        await db.guestSession.upsert({ where: { id: g.id }, update: data, create: { id: g.id, ...data } });
      },
    },
    tokens: {
      async byHash(h) { const r = await db.verificationToken.findUnique({ where: { tokenHash: h } }); return r ? toToken(r) : null; },
      async save(t) {
        const data = { identifier: t.identifier, purpose: t.purpose, tokenHash: t.tokenHash, expiresAt: new Date(t.expiresAt), usedAt: date(t.usedAt), payload: (t.payload ?? undefined) as Prisma.InputJsonValue | undefined };
        await db.verificationToken.upsert({ where: { id: t.id }, update: data, create: { id: t.id, ...data } });
      },
      async removeForIdentifier(identifier) { await db.verificationToken.deleteMany({ where: { identifier } }); },
    },
    phones: {
      async byUser(userId) { const r = await db.phoneNumber.findFirst({ where: { userId }, orderBy: { createdAt: "desc" } }); return r ? toPhone(r) : null; },
      async byE164(e) { const r = await db.phoneNumber.findUnique({ where: { e164: e } }); return r ? toPhone(r) : null; },
      async save(p) {
        const data = {
          userId: p.userId, e164: p.e164, country: p.country, verifiedAt: date(p.verifiedAt), verificationCodeHash: p.codeHash,
          verificationExpiresAt: date(p.codeExpiresAt), verificationAttempts: p.attempts, smsConsent: p.smsConsent, smsConsentAt: date(p.smsConsentAt), optedOutAt: date(p.optedOutAt),
        };
        await db.$transaction(async (tx) => {
          // e164 is globally unique: free a number another user never verified.
          await tx.phoneNumber.deleteMany({ where: { e164: p.e164, id: { not: p.id }, verifiedAt: null } });
          await tx.phoneNumber.upsert({ where: { id: p.id }, update: data, create: { id: p.id, ...data } });
        });
      },
      async removeForUser(userId) { await db.phoneNumber.deleteMany({ where: { userId } }); },
    },
    consents: {
      async append(c: StoredConsent) {
        const guest = c.anonymousId ? uuidOrNull(c.anonymousId) : null;
        await db.consentLog.create({ data: { userId: guest ? null : uuidOrNull(c.userId), guestSessionId: guest, kind: c.kind, version: c.version, granted: c.granted, createdAt: new Date(c.at) } });
      },
      async forUser(userId) {
        if (!UUID.test(userId)) return [];
        const rows = await db.consentLog.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
        return rows.map((r) => ({ userId, kind: r.kind as StoredConsent["kind"], version: r.version, granted: r.granted, at: r.createdAt.toISOString() }));
      },
      // consent_log is append-only; its FK (ON DELETE SET NULL) detaches the rows when the user row is deleted.
      async anonymiseForUser() {},
    },
    profiles: {
      async active(key) {
        const { kind, id } = parseKey(key);
        if (kind === "a") return guestProfile(db, id);
        const r = await db.studentProfile.findFirst({ where: { userId: id, isActive: true }, orderBy: { version: "desc" } });
        return r ? toProfile(r) : null;
      },
      async history(key) {
        const { kind, id } = parseKey(key);
        if (kind === "a") { const p = await guestProfile(db, id); return p ? [p] : []; }
        return (await db.studentProfile.findMany({ where: { userId: id }, orderBy: { version: "asc" } })).map(toProfile);
      },
      async put(key, p) {
        const { kind, id } = parseKey(key);
        if (kind === "a") {
          // Guests keep only their latest profile (guest_session.profile); history starts when the profile is claimed.
          await db.guestSession.update({ where: { id }, data: { profile: p as unknown as Prisma.InputJsonValue, profileVersion: p.version } });
          return;
        }
        await appendProfile(db, id, p);
      },
      async moveOwner(from, _to, toUserId) {
        const { id: guestId } = parseKey(from);
        const p = await guestProfile(db, guestId);
        // The guest's profile becomes the newest version on the user's history; nothing on either side is lost.
        if (p) await appendProfile(db, toUserId, p);
        await db.guestSession.updateMany({ where: { id: guestId }, data: { profile: Prisma_DbNull, profileVersion: 0 } });
      },
      async removeOwner(key) {
        const { kind, id } = parseKey(key);
        if (kind === "a") await db.guestSession.updateMany({ where: { id }, data: { profile: Prisma_DbNull, profileVersion: 0 } });
        else await db.studentProfile.deleteMany({ where: { userId: id } });
      },
    },
    audit: {
      async append(r: AuditRow) {
        await db.auditLog.create({
          data: {
            actorId: uuidOrNull(r.actorId), action: r.action, targetType: r.target.type, targetId: r.target.id, createdAt: new Date(r.at),
            after: (r.detail ?? undefined) as Prisma.InputJsonValue | undefined,
          },
        });
      },
      async all() {
        const rows = await db.auditLog.findMany({ orderBy: { id: "asc" } });
        return rows.map((r) => ({ id: String(r.id), actorId: r.actorId, action: r.action, target: { type: r.targetType ?? "", id: r.targetId ?? "" }, at: r.createdAt.toISOString(), detail: (r.after as Record<string, unknown> | null) ?? undefined }));
      },
    },
  };

  function toGuest(r: Prisma.GuestSessionGetPayload<object>): GuestRecord {
    return { id: r.id, tokenHash: r.tokenHash, claimedByUserId: r.claimedByUserId, claimedAt: iso(r.claimedAt), expiresAt: r.expiresAt.toISOString() };
  }
}

const parseKey = (k: string): { kind: "u" | "a"; id: string } => ({ kind: k.startsWith("a:") ? "a" : "u", id: k.slice(2) });
async function guestProfile(db: Db, id: string): Promise<StudentProfile | null> {
  if (!UUID.test(id)) return null;
  const g = await db.guestSession.findUnique({ where: { id }, select: { profile: true } });
  return g?.profile ? ({ ...(g.profile as object), userId: null, anonymousId: id } as StudentProfile) : null;
}
const Prisma_DbNull = PrismaNs.DbNull;

/** Appends a new active version for the user; the previous active row is kept as history (partial unique index: one active row). */
async function appendProfile(db: Db, userId: string, p: StudentProfile): Promise<void> {
  await db.$transaction(async (tx) => {
    const top = await tx.studentProfile.findFirst({ where: { userId }, orderBy: { version: "desc" }, select: { version: true } });
    const version = Math.max(top?.version ?? 0, 0) + 1;
    await tx.studentProfile.updateMany({ where: { userId, isActive: true }, data: { isActive: false } });
    const { id: _id, userId: _u, anonymousId: _a, version: _v, ...body } = p;
    void _id; void _u; void _a; void _v;
    const level = (body as { academic?: { highestDegree?: { level?: string } } }).academic?.highestDegree?.level;
    await tx.studentProfile.create({
      data: {
        id: p.id && UUID.test(p.id) ? p.id : undefined, userId, version, isActive: true, data: body as unknown as Prisma.InputJsonValue,
        nationality: (body as { personal?: { nationality?: string } }).personal?.nationality ?? null,
        degreeLevel: level && DEGREE.has(level) ? (level as "bachelor") : null, source: "chat",
      },
    });
  });
}
