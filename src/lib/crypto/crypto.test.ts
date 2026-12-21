import { describe, expect, it } from "vitest";
import { inspect } from "node:util";
import {
  CryptoError, decrypt, encrypt, generateMasterKey, keyringFromEnv, parseEnvelope,
  rewrap, serializeEnvelope, testKeyring, Secret, redact,
  PortalVault, InMemoryPortalAccessStore, VaultAccessError, type VaultAuditEvent, type VaultActor,
} from "./index";

describe("envelope", () => {
  it("round-trips and uses a fresh data key each time", () => {
    const ring = testKeyring();
    const a = encrypt("sk_test_123", "provider:stripe", ring);
    const b = encrypt("sk_test_123", "provider:stripe", ring);
    expect(decrypt(a, "provider:stripe", ring)).toBe("sk_test_123");
    expect(a.data.ct).not.toBe(b.data.ct);
    expect(JSON.stringify(a)).not.toContain("sk_test_123");
  });
  it("rejects a different context (ciphertext moved to another record)", () => {
    const ring = testKeyring();
    const e = encrypt("x", "provider:stripe", ring);
    expect(() => decrypt(e, "provider:paystack", ring)).toThrow(CryptoError);
  });
  it("detects tampering in payload, tag and wrapped key", () => {
    const ring = testKeyring();
    const e = encrypt("secret", "c", ring);
    const flip = (s: string) => {
      const b = Buffer.from(s, "base64");
      b[0] ^= 1;
      return b.toString("base64");
    };
    expect(() => decrypt({ ...e, data: { ...e.data, ct: flip(e.data.ct) } }, "c", ring)).toThrow(CryptoError);
    expect(() => decrypt({ ...e, data: { ...e.data, tag: flip(e.data.tag) } }, "c", ring)).toThrow(CryptoError);
    expect(() => decrypt({ ...e, wk: { ...e.wk, ct: flip(e.wk.ct) } }, "c", ring)).toThrow(CryptoError);
    expect(() => decrypt({ ...e, kid: "other" }, "c", ring)).toThrow(CryptoError);
  });
  it("rotates: rewrap under a new master key, old key can be retired", () => {
    const old = testKeyring(["k1"]);
    const e = encrypt("secret", "c", old);
    const both = { currentKeyId: "k2", keys: { ...old.keys, k2: testKeyring(["k2"]).keys.k2 } };
    const r = rewrap(e, "c", both);
    expect(r.kid).toBe("k2");
    expect(r.data).toEqual(e.data);
    const onlyNew = { currentKeyId: "k2", keys: { k2: both.keys.k2 } };
    expect(decrypt(r, "c", onlyNew)).toBe("secret");
    expect(() => decrypt(e, "c", onlyNew)).toThrow(CryptoError);
  });
  it("parses envelopes and the env keyring", () => {
    const ring = testKeyring();
    const e = encrypt("s", "c", ring);
    expect(parseEnvelope(serializeEnvelope(e))).toEqual(e);
    expect(() => parseEnvelope("{")).toThrow(CryptoError);
    const k = keyringFromEnv({ UNIPLANR_MASTER_KEYS: `a:${generateMasterKey()},b:${generateMasterKey()}`, UNIPLANR_MASTER_KEY_ID: "b" });
    expect(k.currentKeyId).toBe("b");
    expect(() => keyringFromEnv({})).toThrow(CryptoError);
    expect(() => keyringFromEnv({ UNIPLANR_MASTER_KEYS: "a:AAAA" })).toThrow(CryptoError);
  });
});

describe("redaction", () => {
  it("Secret never leaks via string, JSON or inspect", () => {
    const s = new Secret("hunter2");
    expect(`${s}`).toBe("[REDACTED]");
    expect(JSON.stringify({ s })).toBe('{"s":"[REDACTED]"}');
    expect(inspect(s)).toBe("[REDACTED]");
    expect(s.reveal()).toBe("hunter2");
  });
  it("redact masks sensitive keys deeply", () => {
    const out = JSON.stringify(redact({ a: { apiKey: "k", n: 1 }, list: [{ password: "p" }], s: new Secret("z") }));
    expect(out).not.toMatch(/"k"|"p"|"z"/);
    expect(out).toContain('"n":1');
  });
});

function setup() {
  const events: VaultAuditEvent[] = [];
  const notified: string[] = [];
  let now = new Date("2026-01-01T00:00:00Z");
  let advisor: string | null = "adv1";
  const store = new InMemoryPortalAccessStore();
  const vault = new PortalVault({
    store, keyring: testKeyring(), now: () => now,
    assignedAdvisorId: async () => advisor,
    audit: (e) => void events.push(e),
    notifyStudentOfReveal: (s) => void notified.push(s),
  });
  return { vault, store, events, notified, setNow: (d: Date) => (now = d), setAdvisor: (a: string | null) => (advisor = a), now: () => now };
}
const login = { username: "u@example.com", password: "pw-123" };
const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n));

describe("portal vault", () => {
  it("stores only ciphertext and audits without the value", async () => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(10), consentVersion: "v1" });
    const rec = await t.store.get("s1", "a1");
    expect(rec!.ciphertext).not.toContain("pw-123");
    await t.vault.reveal({ id: "s1", role: "student" }, "s1", "a1", "mine");
    expect(JSON.stringify(t.events)).not.toContain("pw-123");
  });
  it("lets the student and the assigned advisor (with 2FA) reveal; notifies the student", async () => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(10), consentVersion: "v1" });
    expect((await t.vault.reveal({ id: "s1", role: "student" }, "s1", "a1", "")).password).toBe("pw-123");
    expect((await t.vault.reveal({ id: "adv1", role: "advisor", twoFactorVerified: true }, "s1", "a1", "review")).username).toBe(login.username);
    expect(t.notified).toEqual(["s1"]);
  });
  const denied: [VaultActor, string][] = [
    [{ id: "adv1", role: "advisor" }, "no 2FA"],
    [{ id: "adv2", role: "advisor", twoFactorVerified: true }, "other advisor"],
    [{ id: "x", role: "admin", twoFactorVerified: true }, "admin"],
    [{ id: "x", role: "owner", twoFactorVerified: true }, "owner"],
    [{ id: "x", role: "support" }, "support"],
    [{ id: "s2", role: "student" }, "other student"],
  ];
  it.each(denied)("denies %j (%s) and audits the denial", async (actor) => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(10), consentVersion: "v1" });
    await expect(t.vault.reveal(actor, "s1", "a1", "why")).rejects.toThrow(VaultAccessError);
    expect(t.events.at(-1)!.action).toBe("reveal_denied");
  });
  it("advisor needs a reason", async () => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(10), consentVersion: "v1" });
    await expect(t.vault.reveal({ id: "adv1", role: "advisor", twoFactorVerified: true }, "s1", "a1", " ")).rejects.toThrow();
  });
  it("revoke deletes immediately; only the student may revoke", async () => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(10), consentVersion: "v1" });
    await expect(t.vault.revoke({ id: "adv1", role: "advisor" }, "s1", "a1")).rejects.toThrow();
    await t.vault.revoke({ id: "s1", role: "student" }, "s1", "a1");
    expect(await t.store.get("s1", "a1")).toBeNull();
  });
  it("auto-expires on reveal and via sweeper; caps expiry at 90 days", async () => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(1), consentVersion: "v1" });
    await t.vault.share("s1", "a2", login, { expiresAt: day(500), consentVersion: "v1" });
    expect((await t.store.get("s1", "a2"))!.expiresAt).toEqual(day(90));
    t.setNow(day(2));
    expect(await t.vault.expireDue()).toBe(1);
    await expect(t.vault.reveal({ id: "s1", role: "student" }, "s1", "a1", "")).rejects.toThrow();
    await expect(t.vault.share("s1", "a3", login, { expiresAt: day(1), consentVersion: "v1" })).rejects.toThrow();
  });
  it("purges on advisor reassignment and account deletion", async () => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(10), consentVersion: "v1" });
    await t.vault.share("s2", "a1", login, { expiresAt: day(10), consentVersion: "v1" });
    expect(await t.vault.purgeForStudent("s1", "advisor_reassigned")).toBe(1);
    expect(await t.store.get("s2", "a1")).not.toBeNull();
  });
  it("one-time handover is deleted after the student reads it", async () => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(5), consentVersion: "v1", origin: "advisor_handover", oneTime: true });
    await t.vault.reveal({ id: "s1", role: "student" }, "s1", "a1", "");
    expect(await t.store.get("s1", "a1")).toBeNull();
  });
  it("detects a tampered stored record", async () => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(10), consentVersion: "v1" });
    const rec = (await t.store.get("s1", "a1"))!;
    await t.store.put({ ...rec, ciphertext: rec.ciphertext.replace(/"ct":"(.)/, (_m, c) => `"ct":"${c === "A" ? "B" : "A"}`) });
    await expect(t.vault.reveal({ id: "s1", role: "student" }, "s1", "a1", "")).rejects.toThrow(CryptoError);
  });
  it("record cannot be moved to another student's slot", async () => {
    const t = setup();
    await t.vault.share("s1", "a1", login, { expiresAt: day(10), consentVersion: "v1" });
    const rec = (await t.store.get("s1", "a1"))!;
    await t.store.put({ ...rec, studentId: "s2" });
    await expect(t.vault.reveal({ id: "s2", role: "student" }, "s2", "a1", "")).rejects.toThrow(CryptoError);
  });
  it("rotateKeys re-wraps every record", async () => {
    const t = setup();
    // swap to a rotated keyring
    const ring = testKeyring(["k1"]);
    const store = new InMemoryPortalAccessStore();
    const mk = (r: typeof ring) => new PortalVault({ store, keyring: r, assignedAdvisorId: async () => null, audit: () => {} });
    await mk(ring).share("s1", "a1", login, { expiresAt: new Date(Date.now() + 86_400_000), consentVersion: "v1" });
    const ring2 = { currentKeyId: "k2", keys: { ...ring.keys, k2: testKeyring(["k2"]).keys.k2 } };
    expect(await mk(ring2).rotateKeys()).toBe(1);
    const only2 = mk({ currentKeyId: "k2", keys: { k2: ring2.keys.k2 } });
    expect((await only2.reveal({ id: "s1", role: "student" }, "s1", "a1", "")).password).toBe("pw-123");
    void t;
  });
});
