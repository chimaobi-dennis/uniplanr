import type { StudentProfile } from "@/contracts";
import type { AccountsStore } from "./store";
import type { AuditRow, GuestRecord, PhoneRecord, SessionRecord, StoredConsent, TokenRecord, UserRecord } from "./types";

export function createMemoryStore(): AccountsStore & { _dump(): Record<string, unknown> } {
  const users = new Map<string, UserRecord>();
  const sessions = new Map<string, SessionRecord>();
  const guests = new Map<string, GuestRecord>();
  const tokens = new Map<string, TokenRecord>();
  const phones = new Map<string, PhoneRecord>();
  let consents: StoredConsent[] = [];
  const profiles = new Map<string, StudentProfile[]>();
  const audit: AuditRow[] = [];
  const clone = <T,>(v: T): T => structuredClone(v);
  return {
    users: {
      async byId(id) { const u = users.get(id); return u ? clone(u) : null; },
      async byEmail(email) { for (const u of users.values()) if (u.email === email.toLowerCase()) return clone(u); return null; },
      async save(u) { users.set(u.id, clone(u)); },
      async claimTwoFactorSecret(id, secret) {
        const u = users.get(id); if (!u) return null;
        if (!u.twoFactorSecret && !u.twoFactorEnabledAt) u.twoFactorSecret = secret;
        return u.twoFactorSecret ?? null;
      },
      async remove(id) { users.delete(id); },
    },
    sessions: {
      async byTokenHash(h) { for (const s of sessions.values()) if (s.tokenHash === h) return clone(s); return null; },
      async save(s) { sessions.set(s.id, clone(s)); },
      async revokeForUser(userId) { for (const s of sessions.values()) if (s.userId === userId) s.revokedAt = new Date().toISOString(); },
      async removeForUser(userId) { for (const [k, s] of sessions) if (s.userId === userId) sessions.delete(k); },
    },
    guests: {
      async byTokenHash(h) { for (const g of guests.values()) if (g.tokenHash === h) return clone(g); return null; },
      async byId(id) { const g = guests.get(id); return g ? clone(g) : null; },
      async save(g) { guests.set(g.id, clone(g)); },
    },
    tokens: {
      async byHash(h) { for (const t of tokens.values()) if (t.tokenHash === h) return clone(t); return null; },
      async save(t) { tokens.set(t.id, clone(t)); },
      async removeForIdentifier(identifier) { for (const [k, t] of tokens) if (t.identifier === identifier) tokens.delete(k); },
    },
    phones: {
      async byUser(userId) { for (const p of phones.values()) if (p.userId === userId) return clone(p); return null; },
      async byE164(e) { for (const p of phones.values()) if (p.e164 === e) return clone(p); return null; },
      async save(p) { phones.set(p.id, clone(p)); },
      async removeForUser(userId) { for (const [k, p] of phones) if (p.userId === userId) phones.delete(k); },
    },
    consents: {
      async append(c) { consents.push(clone(c)); },
      async forUser(userId) { return consents.filter((c) => c.userId === userId).map(clone); },
      async anonymiseForUser(userId) { consents = consents.map((c) => (c.userId === userId ? { ...c, userId: "deleted-user" } : c)); },
    },
    profiles: {
      async active(key) { const h = profiles.get(key); return h?.length ? clone(h[h.length - 1]!) : null; },
      async history(key) { return (profiles.get(key) ?? []).map(clone); },
      async put(key, p) { profiles.set(key, [...(profiles.get(key) ?? []), clone(p)]); },
      async moveOwner(from, to, toUserId) {
        const src = profiles.get(from) ?? [];
        const dst = profiles.get(to) ?? [];
        const base = dst.length;
        // Keep destination history; guest versions append after it (never lose either side).
        const moved = src.map((p, i) => ({ ...p, userId: toUserId, anonymousId: null, version: base + i + 1 }));
        profiles.set(to, [...dst, ...moved]);
        profiles.delete(from);
      },
      async removeOwner(key) { profiles.delete(key); },
    },
    audit: {
      async append(r) { audit.push(clone(r)); },
      async all() { return audit.map(clone); },
    },
    _dump: () => ({ users: [...users.values()], sessions: [...sessions.values()], tokens: [...tokens.values()], phones: [...phones.values()], consents, audit }),
  };
}
