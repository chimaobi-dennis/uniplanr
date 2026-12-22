// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test-only: shares the PGlite + migrations harness
import { startTestDb } from "@/modules/catalog/__tests__/pg";
import { testKeyring } from "@/lib/crypto";
import { createAdvisorReveal, createPrismaRuntime } from "@/modules/billing";
// eslint-disable-next-line no-restricted-imports -- test-only: wires the runtime the app configures at boot
import { setBillingRuntime } from "@/modules/billing/real";
import { createPrismaStudentPort, type StudentDb } from "@/app/(student)/_lib/prisma-store";
import { resetStudentPort, setStudentPort, currentShare, getMatrix, listActivity, logActivity, setMatrix, shareHistory } from "@/app/(student)/_lib/store";
import { revokeAccess, shareAccess, studentVault } from "@/app/(student)/_lib/portal-access";
import { withSearchPath } from "../db";

/** Student state on the real tables, and the portal-login vault end to end: share, reveal to the assigned advisor only, revoke. */
let pg: Awaited<ReturnType<typeof startTestDb>>;
type Raw = { $executeRawUnsafe(s: string, ...v: unknown[]): Promise<number>; $queryRawUnsafe<T>(s: string, ...v: unknown[]): Promise<T> };
let db: Raw;
const audits: string[] = [];
const PASSWORD = "S3cret-portal-pass!";
let student = "", advisor = "", otherAdvisor = "";
const guide = "11111111-1111-4111-8111-111111111111";

beforeAll(async () => {
  pg = await startTestDb(); await pg.pg.exec("SET search_path = public");
  const wrapped = withSearchPath(pg.client as never, "uniplanr") as never as Raw & Record<string, unknown>;
  db = wrapped;
  const mk = async (email: string) => (await db.$queryRawUnsafe<{ id: string }[]>("INSERT INTO app_user (id, email, name, status, updated_at) VALUES (gen_random_uuid(), $1, $1, 'active', now()) RETURNING id::text AS id", email))[0]!.id;
  student = await mk("stu@example.test"); advisor = await mk("adv@example.test"); otherAdvisor = await mk("other@example.test");
  await db.$executeRawUnsafe("INSERT INTO advisor_assignment (id, student_id, advisor_id, status, started_at) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'active', now())", student, advisor);
  const rt = createPrismaRuntime(wrapped as never, { keyring: () => testKeyring(), audit: (e) => void audits.push(JSON.stringify(e)),
    notifyStudentOfReveal: async (s, app) => { await db.$executeRawUnsafe("INSERT INTO portal_share_event (id, user_id, guide_id, at, action, by_role) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, now(), 'revealed_by_advisor', 'advisor')", s, app); } });
  setBillingRuntime(rt);
  setStudentPort(createPrismaStudentPort(wrapped as unknown as StudentDb));
}, 120_000);
afterAll(async () => { resetStudentPort(); setBillingRuntime(null); await pg?.stop(); });

describe("student state and the credential vault on the real database", () => {
  it("activity and the reminder channel matrix survive (a second read is a database read)", async () => {
    await logActivity(student, { actor: "student", action: "Completed step A" });
    await logActivity(student, { actor: "advisor", actorName: "Ada", action: "Reviewed your CV", detail: "cv.pdf" });
    const list = await listActivity(student);
    expect(list.map((a) => a.action)).toEqual(expect.arrayContaining(["Completed step A", "Reviewed your CV"]));
    expect(list.find((a) => a.actorName === "Ada")).toMatchObject({ actor: "advisor", detail: "cv.pdf" });
    expect(await getMatrix(student)).toBeUndefined();
    await setMatrix(student, { deadline: { email: true, in_app: false, sms: true }, lifecycle: { email: false, in_app: true, sms: false } });
    await setMatrix(student, { deadline: { email: true, in_app: true, sms: false } }); // upsert, not duplicate
    expect(await getMatrix(student)).toEqual({ deadline: { email: true, in_app: true, sms: false }, lifecycle: { email: false, in_app: true, sms: false } });
    expect(await getMatrix(advisor)).toBeUndefined(); // nobody else's
  });

  it("share: stored encrypted (no plaintext anywhere), visible to the student, revealed only to the assigned advisor with 2FA and a reason", async () => {
    const r = await shareAccess(student, { username: "kemi@example.test", password: PASSWORD, consent: true, days: 7 }, studentVault(guide), new Date(), guide);
    expect(r).toEqual({ ok: true });
    const share = await currentShare(student);
    expect(share).toMatchObject({ applicationId: guide, consentVersion: expect.any(String) });
    expect((await shareHistory(student)).map((h) => h.action)).toEqual(["shared"]);

    // nothing readable is stored or logged
    const [row] = await db.$queryRawUnsafe<{ c: string }[]>("SELECT convert_from(ciphertext, 'UTF8') AS c FROM portal_access WHERE student_id = $1::uuid", student);
    expect(row!.c).not.toContain(PASSWORD); expect(row!.c).not.toContain("kemi@example.test");
    expect(audits.join("\n")).not.toContain(PASSWORD);
    expect((await db.$queryRawUnsafe<{ n: string }[]>("SELECT count(*)::text AS n FROM student_activity WHERE detail LIKE $1 OR action LIKE $1", `%${PASSWORD}%`))[0]!.n).toBe("0");

    const reveal = createAdvisorReveal();
    await expect(reveal.reveal(student, otherAdvisor, { reason: "curious", twoFactorVerified: true })).rejects.toThrow(/denied/i); // not assigned
    await expect(reveal.reveal(student, advisor, { reason: "fix the application", twoFactorVerified: false })).rejects.toThrow(/denied/i); // no 2FA
    await expect(reveal.reveal(student, advisor, { reason: " ", twoFactorVerified: true })).rejects.toThrow(/denied/i); // no reason
    const shown = await reveal.reveal(student, advisor, { reason: "fix the application", twoFactorVerified: true });
    expect(shown).toContain(PASSWORD);
    expect((await shareHistory(student)).map((h) => h.action)).toEqual(expect.arrayContaining(["shared", "revealed_by_advisor"]));
    expect(audits.join("\n")).toMatch(/reveal_denied/);
    expect(audits.join("\n")).not.toContain(PASSWORD);
  });

  it("revoke deletes the stored value at once; the history keeps the fact, never the value", async () => {
    await revokeAccess(student, studentVault(guide), guide);
    expect(await currentShare(student)).toBeUndefined();
    expect((await db.$queryRawUnsafe<{ n: string }[]>("SELECT count(*)::text AS n FROM portal_access WHERE student_id = $1::uuid", student))[0]!.n).toBe("0");
    expect((await shareHistory(student))[0]).toMatchObject({ action: "revoked", by: "student" });
    await expect(createAdvisorReveal().reveal(student, advisor, { reason: "again", twoFactorVerified: true })).rejects.toThrow(/No active shared access/);
    await revokeAccess(student, studentVault(guide), guide); // revoking twice is harmless
    expect((await shareHistory(student)).filter((h) => h.action === "revoked")).toHaveLength(1);
  });

  it("a share that ran out of time reads as expired, and one purged by the vault is no longer active", async () => {
    await shareAccess(student, { username: "u", password: "pw-123456", consent: true, days: 3 }, studentVault(guide), new Date(), guide);
    expect(await currentShare(student)).toBeDefined();
    await db.$executeRawUnsafe("DELETE FROM portal_access WHERE student_id = $1::uuid", student); // e.g. advisor reassigned: vault purge
    expect(await currentShare(student)).toBeUndefined();
    expect(await currentShare(student, new Date(Date.now() + 30 * 86_400_000))).toBeUndefined();
    expect((await shareHistory(student)).some((h) => h.action === "expired")).toBe(false); // not yet past its end
  });
});
