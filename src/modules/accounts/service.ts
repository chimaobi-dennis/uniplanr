import { cache } from "react";
import {
  AppError, ProfilePatchSchema, type Actor, type ConsentRecord, type Permission, type ProfilePatch, type Role, type Session, type StudentProfile,
} from "@/contracts";
import type { AccessSubject, AccountsApi, LoginResult } from "./api";
import { E2E_COOKIE, GUEST_COOKIE, SESSION_COOKIE, type RequestContext } from "./context";
import { toE164, countryOfE164 } from "./dial-codes";
import { DUMMY_HASH, assertPasswordPolicy, hashPassword, hashPasswordUnchecked, needsRehash, verifyPassword } from "./password";
import { isStaff, needsTwoFactor, permissionsFor, hasPermission } from "./permissions";
import { LIMITS, type RateLimiter } from "./rate-limit";
import type { AccountsStore } from "./store";
import { hashToken, newId, newToken, numericCode, safeEqual } from "./tokens";
import { newTotpSecret, otpauthUrl, verifyTotp } from "./totp";
import type { BotCheck, DataParticipant, Mailer, PhoneRecord, SessionRecord, SmsSender, TokenPurpose, UserRecord } from "./types";
import { logger } from "@/lib/log/logger";

export interface AccountsDeps {
  store: AccountsStore;
  ctx: RequestContext;
  mailer: Mailer;
  sms: SmsSender;
  bot: BotCheck;
  limiter: RateLimiter;
  baseUrl?: string;
  clock?: () => Date;
  participants?: DataParticipant[];
  /** Shared across per-request instances (real.ts). Hooks registered by other modules live here. */
  registry?: AccountsRegistry;
}

export interface AuditEntryInput { actorId: string; action: string; target: { type: string; id: string }; before?: unknown; after?: unknown; reason?: string; ip?: string }
export interface AccountsRegistry {
  participants: DataParticipant[];
  /** WS-J1's can(): when set, accounts asks it instead of its own default role map. */
  can?: (actor: Actor, permission: Permission) => boolean | Promise<boolean>;
  /** WS-J1's audit writer: when set, accounts writes audit rows through it. */
  audit?: (entry: AuditEntryInput) => Promise<unknown>;
}
export const createRegistry = (): AccountsRegistry => ({ participants: [] });

const DAY = 86_400_000, MIN = 60_000;
export const TTL = {
  student: 30 * DAY, staff: 2 * 60 * MIN, guest: 90 * DAY,
  emailVerify: 2 * DAY, passwordReset: 60 * MIN, magicLink: 15 * MIN, invite: 7 * DAY, emailChange: 60 * MIN, phoneCode: 10 * MIN,
  impersonationDefault: 15 * MIN, impersonationMax: 30 * MIN,
} as const;

const E2E_ROLES: Role[] = ["student", "advisor", "support", "content_editor", "catalog_manager", "admin", "owner"];

export function createAccountsService(deps: AccountsDeps): AccountsApi {
  const { ctx, mailer, sms, bot, limiter } = deps;
  // One session lookup per request (a page used to do it six times, four statements each). Cached per request by token and by an epoch that
  // every write to users or sessions bumps, so a login, 2FA step, role change or logout later in the same request is never answered from the cache.
  const epoch = cache(() => ({ n: 0 }));
  const bump = () => { epoch().n++; };
  // `deps.store` may be a lazy proxy (real.ts resolves the live store on every access, because this service is created before configureAccounts swaps
  // the in-memory store for Prisma). So nothing here may copy or spread it: every access goes back through `deps.store`, and writes bump the epoch.
  const WRITES = { users: new Set(["save", "remove", "claimTwoFactorSecret"]), sessions: new Set(["save", "revokeForUser", "removeForUser"]) };
  const section = <K extends "users" | "sessions">(name: K): AccountsStore[K] => new Proxy({} as AccountsStore[K], {
    get: (_t, k) => {
      const live = deps.store[name] as unknown as Record<PropertyKey, unknown>;
      const v = live[k];
      if (typeof v !== "function" || !WRITES[name].has(String(k))) return v;
      return async (...a: unknown[]) => { bump(); try { return await (v as (...x: unknown[]) => unknown).apply(live, a); } finally { bump(); } };
    },
  });
  const store: AccountsStore = new Proxy({} as AccountsStore, {
    get: (_t, k) => (k === "users" ? usersView : k === "sessions" ? sessionsView : (deps.store as unknown as Record<PropertyKey, unknown>)[k]),
  });
  const usersView = section("users"), sessionsView = section("sessions");
  const registry = deps.registry ?? createRegistry();
  const participants = registry.participants;
  for (const p of deps.participants ?? []) participants.push(p);
  const clock = deps.clock ?? (() => new Date());
  const nowIso = () => clock().toISOString();
  const baseUrl = deps.baseUrl ?? process.env.APP_URL ?? "http://localhost:3000";
  const lc = (e: string) => e.trim().toLowerCase();
  const keyOf = (a: { userId: string | null; anonymousId: string | null }) => (a.userId ? `u:${a.userId}` : a.anonymousId ? `a:${a.anonymousId}` : "");
  const addMs = (ms: number) => new Date(clock().getTime() + ms).toISOString();
  const expired = (iso: string) => new Date(iso).getTime() <= clock().getTime();

  async function audit(actorId: string | null, action: string, target: { type: string; id: string }, detail?: Record<string, unknown>) {
    if (registry.audit && actorId) {
      const { before, after, reason, ...rest } = detail ?? {};
      await registry.audit({ actorId, action, target, before, after, reason: typeof reason === "string" ? reason : undefined, ...(Object.keys(rest).length ? { after: { ...(after as object | undefined), ...rest } } : {}) });
      return;
    }
    await store.audit.append({ id: newId("aud"), actorId, action, target, at: nowIso(), detail });
  }
  async function guardBot(token: string | undefined) {
    if (!(await bot.verify(token, await ctx.ip?.()))) throw new AppError("validation_failed", "Bot check failed", { details: { field: "botToken" } });
  }
  async function rate(scope: keyof typeof LIMITS, key: string) {
    const l = LIMITS[scope];
    await limiter.hit(`${scope}:${key}`, l.limit, l.windowMs);
  }
  async function issueToken(identifier: string, purpose: TokenPurpose, ttl: number, payload?: Record<string, string>) {
    const token = newToken();
    await store.tokens.save({ id: newId("tok"), identifier, purpose, tokenHash: hashToken(token), payload, expiresAt: addMs(ttl), usedAt: null });
    return token;
  }
  /** Single-use. Returns null for unknown/expired/used tokens (callers throw one generic error). */
  async function consumeToken(token: string, purpose: TokenPurpose) {
    const rec = await store.tokens.byHash(hashToken(token));
    if (!rec || rec.purpose !== purpose || rec.usedAt || expired(rec.expiresAt)) return null;
    rec.usedAt = nowIso();
    await store.tokens.save(rec);
    return rec;
  }
  const badLink = () => new AppError("validation_failed", "This link is invalid or has expired");
  const link = (path: string, token: string) => `${baseUrl}${path}?token=${encodeURIComponent(token)}`;

  // ---- session plumbing -----------------------------------------------------------------------
  function sessionFromRecord(rec: SessionRecord, user: UserRecord): Session {
    return { id: rec.id, userId: user.id, anonymousId: null, roles: user.roles, twoFactorVerified: rec.twoFactorVerified, expiresAt: rec.expiresAt };
  }
  async function e2eSession(): Promise<{ session: Session; subject: AccessSubject } | null> {
    if (!["1", "true"].includes(process.env.E2E_AUTH ?? "") || process.env.NODE_ENV === "production") return null;
    const v = await ctx.get(E2E_COOKIE);
    if (!v || !E2E_ROLES.includes(v as Role)) return null;
    const role = v as Role;
    const roles: Role[] = role === "student" ? ["student"] : ["student", role];
    let userId = `e2e_${role}`;
    if (store.persistent) {
      // Database-backed run: the cookie maps to a real, idempotently provisioned user with a fixed UUID (synthetic data only).
      userId = `00000000-0000-4000-8000-0000000e2e${String(E2E_ROLES.indexOf(role)).padStart(2, "0")}`;
      if (!(await store.users.byId(userId))) {
        await store.users.save({ id: userId, email: `e2e-${role}@example.test`, emailVerifiedAt: nowIso(), name: `E2E ${role}`, passwordHash: null, status: "active", roles, twoFactorSecret: null, twoFactorEnabledAt: null, lastLoginAt: null, createdAt: nowIso() });
      }
    }
    return {
      session: { id: `e2e_sess_${role}`, userId, anonymousId: null, roles, twoFactorVerified: true, expiresAt: addMs(TTL.staff) },
      subject: { userId, roles, permissions: permissionsFor(roles), twoFactorVerified: true, emailVerified: true, authenticatedAt: nowIso() },
    };
  }
  const lookupSession = cache(async (tok: string, _epoch: number): Promise<{ rec: SessionRecord; user: UserRecord } | null> => {
    const rec = await store.sessions.byTokenHash(hashToken(tok));
    if (!rec || rec.revokedAt || expired(rec.expiresAt)) return null;
    const user = await store.users.byId(rec.userId);
    if (!user || user.status !== "active") return null;
    return { rec, user };
  });
  async function current(): Promise<{ rec: SessionRecord; user: UserRecord } | null> {
    const tok = await ctx.get(SESSION_COOKIE);
    if (!tok) return null;
    return lookupSession(tok, epoch().n);
  }
  async function currentGuest() {
    const tok = await ctx.get(GUEST_COOKIE);
    if (!tok) return null;
    const g = await store.guests.byTokenHash(hashToken(tok));
    return g && !g.claimedByUserId && !expired(g.expiresAt) ? g : null;
  }
  async function openSession(user: UserRecord, opts: { twoFactorVerified?: boolean; impersonatorId?: string; ttl?: number } = {}): Promise<Session> {
    const staff = needsTwoFactor(user.roles);
    const ttl = opts.ttl ?? (staff ? TTL.staff : TTL.student);
    const token = newToken();
    const rec: SessionRecord = {
      id: newId("ses"), userId: user.id, tokenHash: hashToken(token), expiresAt: addMs(ttl), createdAt: nowIso(), authenticatedAt: nowIso(),
      twoFactorVerified: opts.twoFactorVerified ?? !staff, impersonatorId: opts.impersonatorId ?? null, revokedAt: null,
    };
    await store.sessions.save(rec);
    await ctx.set(SESSION_COOKIE, token, { maxAgeSeconds: Math.floor(ttl / 1000) });
    return sessionFromRecord(rec, user);
  }
  /**
   * First proof that someone controls the mailbox of an account that was never verified. Whoever registered it may not be the
   * mailbox owner (anyone can register someone else's address and stay signed in), so the password they chose and every session
   * they hold are dropped. The mailbox owner then signs in by link or sets a new password.
   */
  async function takeOverUnverified(user: UserRecord, via: string): Promise<void> {
    user.passwordHash = null;
    user.emailVerifiedAt = nowIso();
    await store.users.save(user);
    await store.sessions.revokeForUser(user.id);
    await audit(user.id, "auth.unverified_account_secured", { type: "user", id: user.id }, { via });
  }
  async function finishLogin(user: UserRecord): Promise<LoginResult> {
    user.lastLoginAt = nowIso();
    await store.users.save(user);
    const guest = await currentGuest();
    if (needsTwoFactor(user.roles)) {
      if (!user.twoFactorEnabledAt) {
        // Session exists so the user can complete setup, but twoFactorVerified stays false.
        await openSession(user, { twoFactorVerified: false });
        return { status: "two_factor_setup_required" };
      }
      await openSession(user, { twoFactorVerified: false });
      if (guest) await claim(guest.id, user.id);
      return { status: "two_factor_required" };
    }
    const session = await openSession(user);
    if (guest) await claim(guest.id, user.id);
    return { status: "ok", session };
  }

  // ---- claim -------------------------------------------------------------------------------
  async function claim(anonymousId: string, userId: string): Promise<void> {
    const guest = await store.guests.byId(anonymousId);
    if (!guest) return;
    if (guest.claimedByUserId && guest.claimedByUserId !== userId) throw new AppError("forbidden", "Guest session already claimed");
    if (guest.claimedByUserId === userId) { await ctx.delete(GUEST_COOKIE); return; }
    // Order matters only for idempotency: participants first, then mark claimed so a failure can be retried.
    await store.profiles.moveOwner(`a:${anonymousId}`, `u:${userId}`, userId);
    for (const p of participants) await p.claim?.(anonymousId, userId);
    guest.claimedByUserId = userId; guest.claimedAt = nowIso();
    await store.guests.save(guest);
    await audit(userId, "guest.claim", { type: "guest", id: anonymousId });
    await ctx.delete(GUEST_COOKIE);
  }

  // ---- helpers for authorisation ----------------------------------------------------------------
  async function requireSessionUser() {
    const c = await current();
    if (!c) throw new AppError("unauthenticated", "Sign in required");
    return c;
  }
  /** Permission check: WS-J1's can() when registered, otherwise the default role map. */
  async function may(user: { id: string; roles: Role[] }, perm: Permission): Promise<boolean> {
    if (registry.can) return registry.can({ userId: user.id, anonymousId: null, roles: user.roles }, perm);
    return hasPermission(user.roles, perm);
  }
  const notImpersonating = (rec: SessionRecord) => {
    if (rec.impersonatorId) throw new AppError("forbidden", "Not allowed while impersonating");
  };
  async function selfOrPermission(userId: string, perm: Permission) {
    const c = await requireSessionUser();
    if (c.user.id === userId) { notImpersonating(c.rec); return c; }
    if (!(await may(c.user, perm)) || !c.rec.twoFactorVerified) throw new AppError("forbidden", "Not allowed");
    return c;
  }

  const api: AccountsApi = {
    registerParticipant(p) { if (!participants.some((x) => x.name === p.name)) participants.push(p); },
    setPermissionChecker(fn) { registry.can = fn; },
    setAuditWriter(fn) { registry.audit = fn; },

    async getSession() {
      const e = await e2eSession();
      if (e) return e.session;
      const c = await current();
      if (c) return sessionFromRecord(c.rec, c.user);
      const g = await currentGuest();
      return g ? { id: `guest_${g.id}`, userId: null, anonymousId: g.id, roles: [], twoFactorVerified: false, expiresAt: g.expiresAt } : null;
    },
    async requireUser() {
      const e = await e2eSession();
      if (e) return { userId: e.session.userId!, anonymousId: null, roles: e.session.roles };
      const c = await requireSessionUser();
      return { userId: c.user.id, anonymousId: null, roles: c.user.roles, ...(c.rec.impersonatorId ? { impersonatedBy: c.rec.impersonatorId } : {}) };
    },
    async requireRole(...roles) {
      const e = await e2eSession();
      let actor: Actor & { userId: string };
      let verified: boolean;
      if (e) { actor = { userId: e.session.userId!, anonymousId: null, roles: e.session.roles }; verified = true; }
      else {
        const c = await requireSessionUser();
        actor = { userId: c.user.id, anonymousId: null, roles: c.user.roles, ...(c.rec.impersonatorId ? { impersonatedBy: c.rec.impersonatorId } : {}) };
        verified = c.rec.twoFactorVerified;
      }
      if (!roles.some((r) => actor.roles.includes(r))) throw new AppError("forbidden", "Missing role");
      if (needsTwoFactor(actor.roles) && !verified) {
        throw new AppError("forbidden", "Two-factor verification required", { details: { twoFactorRequired: true } });
      }
      return actor;
    },
    async requireActor() {
      const e = await e2eSession();
      if (e) return { userId: e.session.userId, anonymousId: null, roles: e.session.roles };
      const c = await current();
      if (c) return { userId: c.user.id, anonymousId: null, roles: c.user.roles, ...(c.rec.impersonatorId ? { impersonatedBy: c.rec.impersonatorId } : {}) };
      const s = (await api.getSession()) ?? (await api.startAnonymousSession());
      return { userId: null, anonymousId: s.anonymousId, roles: [] };
    },
    async peekActor() {
      const e = await e2eSession();
      if (e) return { userId: e.session.userId, anonymousId: null, roles: e.session.roles };
      const c = await current();
      if (c) return { userId: c.user.id, anonymousId: null, roles: c.user.roles, ...(c.rec.impersonatorId ? { impersonatedBy: c.rec.impersonatorId } : {}) };
      const g = await currentGuest();
      return g ? { userId: null, anonymousId: g.id, roles: [] } : null;
    },
    async getAccessSubject() {
      const e = await e2eSession();
      if (e) return e.subject;
      const c = await current();
      if (!c) return null;
      return {
        userId: c.user.id, roles: c.user.roles, permissions: permissionsFor(c.user.roles), twoFactorVerified: c.rec.twoFactorVerified,
        emailVerified: !!c.user.emailVerifiedAt, authenticatedAt: c.rec.authenticatedAt, ...(c.rec.impersonatorId ? { impersonatedBy: c.rec.impersonatorId } : {}),
      };
    },
    async whoAmI() {
      const e = await e2eSession();
      if (e) { const u = await store.users.byId(e.subject.userId); return { userId: e.subject.userId, email: u?.email ?? `${e.session.roles.at(-1)}@example.test`, name: u?.name ?? null, roles: e.session.roles, twoFactorVerified: true, twoFactorEnabled: true }; }
      const c = await current();
      if (!c) return null;
      return { userId: c.user.id, email: c.user.email, name: c.user.name ?? null, roles: c.user.roles, twoFactorVerified: c.rec.twoFactorVerified, twoFactorEnabled: !!c.user.twoFactorEnabledAt, ...(c.rec.impersonatorId ? { impersonation: { by: c.rec.impersonatorId, expiresAt: c.rec.expiresAt } } : {}) };
    },
    async startAnonymousSession() {
      const existing = await currentGuest();
      if (existing) return { id: `guest_${existing.id}`, userId: null, anonymousId: existing.id, roles: [], twoFactorVerified: false, expiresAt: existing.expiresAt };
      const token = newToken();
      const g = { id: newId("anon"), tokenHash: hashToken(token), claimedByUserId: null, claimedAt: null, expiresAt: addMs(TTL.guest) };
      await store.guests.save(g);
      await ctx.set(GUEST_COOKIE, token, { maxAgeSeconds: Math.floor(TTL.guest / 1000) });
      return { id: `guest_${g.id}`, userId: null, anonymousId: g.id, roles: [], twoFactorVerified: false, expiresAt: g.expiresAt };
    },
    async claimSession(anonymousId, userId) {
      // Authorisation: only the signed-in owner of `userId` holding the guest cookie for `anonymousId` may claim (or a trusted internal caller via register/login).
      const c = await requireSessionUser();
      if (c.user.id !== userId) throw new AppError("forbidden", "Not allowed");
      const g = await currentGuest();
      if (!g || g.id !== anonymousId) {
        const rec = await store.guests.byId(anonymousId);
        if (rec?.claimedByUserId === userId) return; // idempotent retry
        throw new AppError("forbidden", "Not allowed");
      }
      await claim(anonymousId, userId);
    },

    // ---- credentials ----------------------------------------------------------------------
    async register({ email, password, name, botToken, consents }) {
      const e = lc(email);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new AppError("validation_failed", "Invalid email", { details: { field: "email" } });
      assertPasswordPolicy(password);
      await guardBot(botToken);
      await rate("register", (await ctx.ip?.()) ?? e);
      const existing = await store.users.byEmail(e);
      if (existing) {
        await mailer.send({ to: e, template: "account_exists", data: { loginUrl: `${baseUrl}/login` } });
        return { status: "verify_email" as const };
      }
      const user: UserRecord = {
        id: newId("usr"), email: e, emailVerifiedAt: null, name: name?.trim() || null, passwordHash: await hashPassword(password), status: "active",
        roles: ["student"], twoFactorSecret: null, twoFactorEnabledAt: null, lastLoginAt: null, createdAt: nowIso(),
      };
      await store.users.save(user);
      if (consents) {
        for (const kind of ["terms", "privacy"] as const) {
          await store.consents.append({ userId: user.id, kind, version: consents[kind], granted: true, at: nowIso() });
        }
      }
      const token = await issueToken(user.id, "email_verify", TTL.emailVerify);
      await mailer.send({ to: e, template: "verify_email", data: { verifyUrl: link("/verify", token) } });
      // No signup wall and no lost work: sign the new user in and claim the guest session straight away.
      await finishLogin(user);
      return { status: "verify_email" as const };
    },
    async login({ email, password, botToken }) {
      const e = lc(email);
      await guardBot(botToken);
      const rlKey = `${(await ctx.ip?.()) ?? "?"}:${e}`;
      await rate("login", rlKey);
      const user = await store.users.byEmail(e);
      const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
      // The person always sees the same message (no account enumeration); the server log says which check failed. Never the password, hash or email.
      const refuse = (reason: string): never => {
        logger.warn("auth.login_refused", { reason, userFound: !!user, status: user?.status ?? null }); // never the password, hash, email or their lengths
        throw new AppError("unauthenticated", "Incorrect email or password");
      };
      if (!user) return refuse("unknown_email");
      if (!user.passwordHash) return refuse("no_password_set");
      if (!ok) return refuse("password_mismatch");
      if (user.status !== "active") return refuse("account_not_active");
      if (isStaff(user.roles) && !user.emailVerifiedAt) return refuse("staff_email_not_verified");
      await limiter.reset(`login:${rlKey}`);
      // Upgrade legacy $2y$/$2a$ hashes to $2b$ on successful login.
      if (needsRehash(user.passwordHash)) { user.passwordHash = await hashPasswordUnchecked(password); await store.users.save(user); }
      return finishLogin(user);
    },
    async loginWithOAuth(p) {
      const e = lc(p.email);
      if (!p.emailVerified) throw new AppError("unauthenticated", "Email not verified by provider");
      let user = await store.users.byEmail(e);
      if (!user) {
        user = {
          id: newId("usr"), email: e, emailVerifiedAt: nowIso(), name: p.name ?? null, passwordHash: null, status: "active", roles: ["student"],
          twoFactorSecret: null, twoFactorEnabledAt: null, lastLoginAt: null, createdAt: nowIso(),
        };
        await store.users.save(user);
      } else if (user.status !== "active") throw new AppError("unauthenticated", "Account unavailable");
      else if (!user.emailVerifiedAt) await takeOverUnverified(user, "oauth");
      await audit(user.id, "auth.oauth_login", { type: "user", id: user.id }, { provider: p.provider });
      return finishLogin(user);
    },
    async logout() {
      const tok = await ctx.get(SESSION_COOKIE);
      if (tok) {
        const rec = await store.sessions.byTokenHash(hashToken(tok));
        if (rec) { rec.revokedAt = nowIso(); await store.sessions.save(rec); }
      }
      await ctx.delete(SESSION_COOKIE);
    },
    async verifyEmail(token) {
      const rec = await consumeToken(token, "email_verify");
      if (!rec) throw badLink();
      const user = await store.users.byId(rec.identifier);
      if (!user) throw badLink();
      if (user.emailVerifiedAt) return { signInAgain: false };
      // Confirmed in the browser that registered: the same person set the password and reads the mailbox.
      const c = await current();
      if (c?.user.id === user.id) {
        user.emailVerifiedAt = nowIso();
        await store.users.save(user);
        return { signInAgain: false };
      }
      await takeOverUnverified(user, "verify_link");
      return { signInAgain: true };
    },
    async resendVerification(email) {
      const user = await store.users.byEmail(lc(email));
      await rate("passwordReset", lc(email));
      if (!user || user.emailVerifiedAt) return;
      const token = await issueToken(user.id, "email_verify", TTL.emailVerify);
      await mailer.send({ to: user.email, template: "verify_email", data: { verifyUrl: link("/verify", token) } });
    },
    async requestPasswordReset(email, botToken) {
      await guardBot(botToken);
      const e = lc(email);
      await rate("passwordReset", e);
      const user = await store.users.byEmail(e);
      if (!user || user.status !== "active") return; // identical response either way
      const token = await issueToken(user.id, "password_reset", TTL.passwordReset);
      await mailer.send({ to: e, template: "password_reset", data: { resetUrl: link("/reset-password", token) } });
    },
    async resetPassword(token, newPassword) {
      assertPasswordPolicy(newPassword);
      const rec = await consumeToken(token, "password_reset");
      if (!rec) throw badLink();
      const user = await store.users.byId(rec.identifier);
      if (!user) throw badLink();
      user.passwordHash = await hashPassword(newPassword);
      user.emailVerifiedAt ??= nowIso(); // they proved control of the mailbox
      await store.users.save(user);
      await store.sessions.revokeForUser(user.id); // every device is signed out
      await audit(user.id, "auth.password_reset", { type: "user", id: user.id });
    },
    async requestMagicLink(email, botToken) {
      await guardBot(botToken);
      const e = lc(email);
      await rate("passwordReset", e);
      const user = await store.users.byEmail(e);
      if (!user || user.status !== "active" || isStaff(user.roles)) return; // staff use password + 2FA
      const token = await issueToken(user.id, "magic_link", TTL.magicLink);
      await mailer.send({ to: e, template: "magic_link", data: { loginUrl: link("/magic", token) } });
    },
    async consumeMagicLink(token) {
      const rec = await consumeToken(token, "magic_link");
      if (!rec) throw badLink();
      const user = await store.users.byId(rec.identifier);
      if (!user || user.status !== "active") throw badLink();
      if (!user.emailVerifiedAt) await takeOverUnverified(user, "magic_link");
      return finishLogin(user);
    },
    async changePassword(currentPw, next) {
      const c = await requireSessionUser();
      notImpersonating(c.rec);
      assertPasswordPolicy(next);
      if (!(await verifyPassword(currentPw, c.user.passwordHash))) throw new AppError("unauthenticated", "Current password is incorrect");
      c.user.passwordHash = await hashPassword(next);
      await store.users.save(c.user);
    },
    async requestEmailChange(newEmail, currentPassword) {
      const c = await requireSessionUser();
      notImpersonating(c.rec);
      await rate("login", `emailchange:${c.user.id}`);
      if (!(await verifyPassword(currentPassword, c.user.passwordHash))) throw new AppError("unauthenticated", "Current password is incorrect");
      const e = lc(newEmail);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new AppError("validation_failed", "Invalid email", { details: { field: "email" } });
      if (await store.users.byEmail(e)) return; // do not reveal that the address is taken
      const token = await issueToken(c.user.id, "email_change", TTL.emailChange, { newEmail: e });
      await mailer.send({ to: e, template: "email_change", data: { confirmUrl: link("/verify", token) } });
    },
    async confirmEmailChange(token) {
      const rec = await consumeToken(token, "email_change");
      const newEmail = rec?.payload?.newEmail;
      if (!rec || !newEmail) throw badLink();
      const user = await store.users.byId(rec.identifier);
      if (!user || (await store.users.byEmail(newEmail))) throw badLink();
      user.email = newEmail; user.emailVerifiedAt = nowIso();
      await store.users.save(user);
      await audit(user.id, "auth.email_changed", { type: "user", id: user.id });
    },

    // ---- invites, roles, 2FA, impersonation ---------------------------------------------------
    async createInvite({ email, roles, name }) {
      const c = await requireSessionUser();
      notImpersonating(c.rec);
      if (!(await may(c.user, "users.invite")) || !c.rec.twoFactorVerified) throw new AppError("forbidden", "Not allowed");
      assertGrantable(c.user.roles, roles);
      const e = lc(email);
      if (await store.users.byEmail(e)) throw new AppError("conflict", "A user with this email already exists");
      const user: UserRecord = {
        id: newId("usr"), email: e, emailVerifiedAt: null, name: name ?? null, passwordHash: null, status: "active", roles: [...new Set<Role>(["student", ...roles])],
        twoFactorSecret: null, twoFactorEnabledAt: null, lastLoginAt: null, createdAt: nowIso(),
      };
      await store.users.save(user);
      const token = await issueToken(user.id, "invite", TTL.invite);
      const inviteUrl = link("/invite", token);
      await mailer.send({ to: e, template: "invite", data: { inviteUrl } });
      await audit(c.user.id, "users.invite", { type: "user", id: user.id }, { roles });
      return { inviteUrl };
    },
    async acceptInvite(token, { password, name }) {
      assertPasswordPolicy(password);
      const rec = await consumeToken(token, "invite");
      if (!rec) throw badLink();
      const user = await store.users.byId(rec.identifier);
      if (!user || user.passwordHash) throw badLink();
      user.passwordHash = await hashPassword(password);
      user.emailVerifiedAt = nowIso();
      if (name) user.name = name;
      await store.users.save(user);
      return finishLogin(user);
    },
    async setUserRoles(targetUserId, roles, reason) {
      const c = await requireSessionUser();
      notImpersonating(c.rec);
      if (c.user.id === targetUserId) throw new AppError("forbidden", "You cannot change your own roles");
      if (!reason.trim()) throw new AppError("validation_failed", "A reason is required");
      if (!c.rec.twoFactorVerified) throw new AppError("forbidden", "Two-factor verification required", { details: { twoFactorRequired: true } });
      assertGrantable(c.user.roles, roles);
      const target = await store.users.byId(targetUserId);
      if (!target) throw new AppError("not_found", "User not found");
      // Demoting an admin/owner needs the same rank as granting one.
      if (target.roles.some((r) => r === "admin" || r === "owner")) assertGrantable(c.user.roles, ["admin"]);
      const before = target.roles;
      target.roles = [...new Set<Role>(["student", ...roles])];
      await store.users.save(target);
      await store.sessions.revokeForUser(target.id); // new roles apply on next sign-in, including 2FA rules
      await audit(c.user.id, "users.set_roles", { type: "user", id: target.id }, { before, after: target.roles, reason });
    },
    async beginTwoFactorSetup() {
      const c = await requireSessionUser();
      notImpersonating(c.rec);
      if (c.user.twoFactorEnabledAt) throw new AppError("conflict", "Two-factor is already enabled");
      // One secret per setup, however many times the page renders (re-render, wrong code, parallel requests): claimed atomically in the store.
      const secret = await store.users.claimTwoFactorSecret(c.user.id, newTotpSecret());
      if (!secret) throw new AppError("conflict", "Two-factor setup is not available for this account");
      c.user.twoFactorSecret = secret;
      return { secret, otpauthUrl: otpauthUrl(secret, c.user.email) };
    },
    async confirmTwoFactorSetup(code) {
      const c = await requireSessionUser();
      await rate("twoFactor", c.user.id);
      if (!c.user.twoFactorSecret || !verifyTotp(c.user.twoFactorSecret, code, clock().getTime())) throw new AppError("validation_failed", "Incorrect code");
      c.user.twoFactorEnabledAt = nowIso();
      await store.users.save(c.user);
      c.rec.twoFactorVerified = true;
      await store.sessions.save(c.rec);
      await audit(c.user.id, "auth.2fa_enabled", { type: "user", id: c.user.id });
      return { recoveryNote: "Store the authenticator seed safely; an owner can reset 2FA if you lose it." };
    },
    async verifyTwoFactor(code) {
      const c = await requireSessionUser();
      await rate("twoFactor", c.user.id);
      if (!c.user.twoFactorSecret || !c.user.twoFactorEnabledAt || !verifyTotp(c.user.twoFactorSecret, code, clock().getTime())) {
        throw new AppError("unauthenticated", "Incorrect code");
      }
      await limiter.reset(`twoFactor:${c.user.id}`);
      c.rec.twoFactorVerified = true; c.rec.authenticatedAt = nowIso();
      await store.sessions.save(c.rec);
      const guest = await currentGuest();
      if (guest) await claim(guest.id, c.user.id);
      return sessionFromRecord(c.rec, c.user);
    },
    async startImpersonation({ targetUserId, reason, ttlMinutes }) {
      const c = await requireSessionUser();
      notImpersonating(c.rec);
      if (!(await may(c.user, "users.impersonate")) || !c.rec.twoFactorVerified) throw new AppError("forbidden", "Not allowed");
      if (!reason.trim()) throw new AppError("validation_failed", "A reason is required");
      if (targetUserId === c.user.id) throw new AppError("validation_failed", "Cannot impersonate yourself");
      const target = await store.users.byId(targetUserId);
      if (!target || target.status !== "active") throw new AppError("not_found", "User not found");
      if (isStaff(target.roles)) throw new AppError("forbidden", "Staff accounts cannot be impersonated");
      const ttl = Math.min(Math.max(ttlMinutes ?? 15, 1) * MIN, TTL.impersonationMax);
      // Keep the admin's own session token so endImpersonation can restore it.
      const adminToken = await ctx.get(SESSION_COOKIE);
      const session = await openSession(target, { impersonatorId: c.user.id, twoFactorVerified: true, ttl });
      await ctx.set("uniplanr-admin-return", adminToken ?? "", { maxAgeSeconds: Math.floor(ttl / 1000) });
      await audit(c.user.id, "users.impersonate.start", { type: "user", id: target.id }, { reason, ttlMs: ttl });
      return { session, expiresAt: session.expiresAt };
    },
    async endImpersonation() {
      const c = await requireSessionUser();
      if (!c.rec.impersonatorId) return;
      c.rec.revokedAt = nowIso();
      await store.sessions.save(c.rec);
      await audit(c.rec.impersonatorId, "users.impersonate.end", { type: "user", id: c.user.id });
      const back = await ctx.get("uniplanr-admin-return");
      await ctx.delete("uniplanr-admin-return");
      if (back) await ctx.set(SESSION_COOKIE, back, { maxAgeSeconds: Math.floor(TTL.staff / 1000) });
      else await ctx.delete(SESSION_COOKIE);
    },
    async forceLogout(targetUserId, reason) {
      const c = await requireSessionUser();
      if (!(await may(c.user, "users.force_logout")) || !c.rec.twoFactorVerified) throw new AppError("forbidden", "Not allowed");
      await store.sessions.revokeForUser(targetUserId);
      await audit(c.user.id, "users.force_logout", { type: "user", id: targetUserId }, { reason });
    },

    // ---- profile, consent, phone --------------------------------------------------------------
    async getProfile(actor) {
      await assertActorMatchesSession(actor);
      return store.profiles.active(keyOf(actor));
    },
    async updateProfile(actor, patch: ProfilePatch) {
      await assertActorMatchesSession(actor);
      const parsed = ProfilePatchSchema.parse(patch);
      const key = keyOf(actor);
      const cur = await store.profiles.active(key);
      const base = cur ?? ({
        id: newId("prof"), userId: actor.userId, anonymousId: actor.anonymousId, version: 0,
        personal: {}, academic: { coursework: [], languageTests: [] }, preferences: {}, updatedAt: nowIso(),
      } as unknown as StudentProfile);
      const next = {
        ...base, id: newId("prof"), version: base.version + 1,
        personal: { ...base.personal, ...parsed.personal },
        academic: { ...base.academic, ...parsed.academic },
        preferences: { ...base.preferences, ...parsed.preferences },
        updatedAt: nowIso(),
      } as StudentProfile;
      await store.profiles.put(key, next);
      return next;
    },
    async recordConsent(record: ConsentRecord) {
      const c = await current();
      const g = c ? null : await currentGuest();
      if (!c && !g) throw new AppError("unauthenticated", "No session");
      await store.consents.append({ ...record, userId: c ? c.user.id : g!.id, at: nowIso(), ...(g ? { anonymousId: g.id } : {}) });
    },
    async listConsents() {
      const c = await requireSessionUser();
      return store.consents.forUser(c.user.id);
    },
    async addPhone({ number, country }) {
      const c = await requireSessionUser();
      notImpersonating(c.rec);
      await rate("phoneCode", c.user.id);
      const e164 = toE164(number, country);
      if (!e164) throw new AppError("validation_failed", "Invalid phone number", { details: { field: "number" } });
      const taken = await store.phones.byE164(e164);
      if (taken && taken.userId !== c.user.id && taken.verifiedAt) throw new AppError("conflict", "This number cannot be used");
      const code = numericCode(6);
      const prev = await store.phones.byUser(c.user.id);
      const rec: PhoneRecord = {
        id: prev?.id ?? newId("ph"), userId: c.user.id, e164, country: country ?? countryOfE164(e164) ?? "XX", verifiedAt: null,
        codeHash: hashToken(code), codeExpiresAt: addMs(TTL.phoneCode), attempts: 0, smsConsent: false, smsConsentAt: null, optedOutAt: null,
      };
      await store.phones.save(rec);
      await sms.send(e164, `Your Uniplanr code is ${code}`);
      return { e164 };
    },
    async verifyPhone(code) {
      const c = await requireSessionUser();
      const p = await store.phones.byUser(c.user.id);
      if (!p || !p.codeHash || !p.codeExpiresAt || expired(p.codeExpiresAt) || p.attempts >= 5) throw new AppError("validation_failed", "Code is invalid or expired");
      p.attempts += 1;
      if (!safeEqual(hashToken(code), p.codeHash)) { await store.phones.save(p); throw new AppError("validation_failed", "Code is invalid or expired"); }
      p.verifiedAt = nowIso(); p.codeHash = null; p.codeExpiresAt = null; p.attempts = 0;
      await store.phones.save(p);
    },
    async setSmsConsent(granted) {
      const c = await requireSessionUser();
      notImpersonating(c.rec);
      const p = await store.phones.byUser(c.user.id);
      if (!p?.verifiedAt) throw new AppError("validation_failed", "Verify your phone number first");
      p.smsConsent = granted; p.smsConsentAt = nowIso(); p.optedOutAt = granted ? null : nowIso();
      await store.phones.save(p);
      await store.consents.append({ userId: c.user.id, kind: "sms_opt_in", version: "v1", granted, at: nowIso() });
    },

    // ---- privacy ---------------------------------------------------------------------------
    async exportUserData(userId) {
      const c = await selfOrPermission(userId, "users.export");
      const user = await store.users.byId(userId);
      if (!user) throw new AppError("not_found", "User not found");
      const phone = await store.phones.byUser(userId);
      const data: Record<string, unknown> = {
        exportedAt: nowIso(),
        account: { id: user.id, email: user.email, name: user.name, roles: user.roles, createdAt: user.createdAt, emailVerifiedAt: user.emailVerifiedAt, lastLoginAt: user.lastLoginAt },
        profile: await store.profiles.active(`u:${userId}`),
        profileHistory: await store.profiles.history(`u:${userId}`),
        consents: await store.consents.forUser(userId),
        phone: phone ? { e164: phone.e164, verified: !!phone.verifiedAt, smsConsent: phone.smsConsent } : null,
      };
      for (const p of participants) if (p.export) data[p.name] = await p.export(userId);
      await audit(c.user.id, "users.export", { type: "user", id: userId });
      const json = JSON.stringify(data, null, 2);
      return { downloadUrl: `data:application/json;charset=utf-8;base64,${Buffer.from(json).toString("base64")}` };
    },
    async deleteUser(userId) {
      const c = await selfOrPermission(userId, "users.delete");
      const user = await store.users.byId(userId);
      if (!user) throw new AppError("not_found", "User not found");
      if (user.roles.includes("owner") && c.user.id !== userId) throw new AppError("forbidden", "Owners cannot be deleted by others");
      for (const p of participants) await p.delete?.(userId);
      await store.profiles.removeOwner(`u:${userId}`);
      await store.phones.removeForUser(userId);
      await store.tokens.removeForIdentifier(userId);
      await store.consents.anonymiseForUser(userId);
      await store.sessions.removeForUser(userId);
      await store.users.remove(userId);
      // Audit keeps ids only: no email, no name.
      await audit(c.user.id, "users.delete", { type: "user", id: userId });
      await mailer.send({ to: user.email, template: "account_deleted", data: {} });
      if (c.user.id === userId) { await ctx.delete(SESSION_COOKIE); await ctx.delete(GUEST_COOKIE); }
    },
  };

  /** Authorisation always from the session: the Actor passed in must be the caller. */
  async function assertActorMatchesSession(actor: Actor) {
    const e = await e2eSession();
    const c = e ? null : await current();
    const uid = e ? e.session.userId : c?.user.id ?? null;
    if (actor.userId) {
      if (actor.userId !== uid) throw new AppError("forbidden", "Not allowed");
      return;
    }
    const g = await currentGuest();
    if (!actor.anonymousId || !g || g.id !== actor.anonymousId) throw new AppError("forbidden", "Not allowed");
  }
  function assertGrantable(granter: readonly Role[], roles: readonly Role[]) {
    const needsOwner = roles.some((r) => r === "admin" || r === "owner");
    if (needsOwner && !hasPermission(granter, "roles.grant_admin")) throw new AppError("forbidden", "Only an owner can grant admin roles");
    if (roles.some((r) => r !== "student") && !hasPermission(granter, "roles.grant_staff")) throw new AppError("forbidden", "Not allowed to grant staff roles");
    if (roles.includes("owner") && !granter.includes("owner")) throw new AppError("forbidden", "Only an owner can grant owner");
  }
  return api;
}
