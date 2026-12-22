/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Integration (WS-Z): the pre-WS-B permissive accounts fake, kept for chat unit tests that use arbitrary actors.
// WS-B's fake now enforces that the actor matches the cookie session.
import { AppError, type ProfilePatch, type Session, type StudentProfile } from "@/contracts";
import type { AccountsApi } from "../../accounts";
import { fixtureProfile, fixtureSession } from "../../accounts";

export function createAccountsFake(opts: { signedIn?: boolean } = {}): AccountsApi {
  return createPermissive(opts) as unknown as AccountsApi;
}
function createPermissive(opts: { signedIn?: boolean }): Record<string, any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  let session: Session | null = opts.signedIn === false ? null : fixtureSession;
  const profiles = new Map<string, StudentProfile>([[fixtureProfile.userId!, fixtureProfile]]);
  const keyOf = (a: { userId: string | null; anonymousId: string | null }) => a.userId ?? a.anonymousId ?? "";
  return {
    async getSession() { return session; },
    async requireUser() {
      if (!session?.userId) throw new AppError("unauthenticated", "Sign in required");
      return { userId: session.userId, anonymousId: null, roles: session.roles };
    },
    async requireRole(...roles) {
      const a = await this.requireUser();
      if (!roles.some((r) => a.roles.includes(r))) throw new AppError("forbidden", "Missing role");
      return a;
    },
    async startAnonymousSession() {
      session = { id: "sess_anon", userId: null, anonymousId: "anon_1", roles: [], twoFactorVerified: false, expiresAt: "2027-01-01T00:00:00Z" };
      return session;
    },
    async claimSession(anonymousId, userId) {
      const p = profiles.get(anonymousId);
      if (p) { profiles.set(userId, { ...p, userId, anonymousId: null }); profiles.delete(anonymousId); }
    },
    async getProfile(actor) { return profiles.get(keyOf(actor)) ?? null; },
    async updateProfile(actor, patch: ProfilePatch) {
      const cur = profiles.get(keyOf(actor)) ?? { ...fixtureProfile, id: "prof_new", userId: actor.userId, anonymousId: actor.anonymousId, version: 0 };
      const next: StudentProfile = {
        ...cur, version: cur.version + 1,
        personal: { ...cur.personal, ...patch.personal },
        academic: { ...cur.academic, ...patch.academic } as StudentProfile["academic"],
        preferences: { ...cur.preferences, ...patch.preferences } as StudentProfile["preferences"],
        updatedAt: new Date().toISOString(),
      };
      profiles.set(keyOf(actor), next);
      return next;
    },
    async recordConsent() {},
    async exportUserData() { return { downloadUrl: "https://example.test/export.zip" }; },
    async deleteUser(userId) { profiles.delete(userId); },
  };
}
