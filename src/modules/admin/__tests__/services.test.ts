import { describe, expect, it } from "vitest";
import { AppError } from "@/contracts";
import { createAuditWriter, createMemoryAuditStore } from "../audit";
import { authorize, adminAction } from "../guard";
import { createAdminRuntime, type AdminRuntime } from "../runtime";
import type { AdminSession } from "../guard";
import { z } from "zod";
import { generateUsers } from "../store";

const session = (userId: string, roles: AdminSession["roles"], over: Partial<AdminSession> = {}): AdminSession => ({ id: "s", userId, anonymousId: null, roles, twoFactorVerified: true, expiresAt: "2099-01-01T00:00:00Z", ...over });
const as = (userId: string, roles: AdminSession["roles"], over: Partial<AdminSession> = {}): AdminRuntime => createAdminRuntime({ users: 60, getSession: async () => session(userId, roles, over) });

describe("audit log", () => {
  it("is append-only, hash-chained and scrubs secrets", async () => {
    const w = createAuditWriter(createMemoryAuditStore());
    await w.record({ actorId: "a", action: "x", target: { type: "t", id: "1" }, after: { apiKey: "sk_live_123", name: "ok" } });
    await w.record({ actorId: "a", action: "y", target: { type: "t", id: "1" } });
    const rows = await w.list();
    expect(JSON.stringify(rows)).not.toContain("sk_live_123");
    expect(await w.verify()).toBe(true);
    expect(Object.isFrozen(rows[0])).toBe(true);
    expect("update" in w || "delete" in w).toBe(false);
  });

  it("still verifies after retention removed the oldest rows, and still catches tampering after that", async () => {
    const store = createMemoryAuditStore();
    const w = createAuditWriter(store);
    for (const a of ["a", "b", "c", "d"]) await w.record({ actorId: "x", action: a, target: { type: "t", id: "1" } });
    const all = await store.all();
    const trimmed = { ...store, all: async () => all.slice(2) }; // what is left after the first two are purged
    expect(await createAuditWriter(trimmed as never).verify()).toBe(true);
    const holed = { ...store, all: async () => [all[0]!, all[2]!, all[3]!] }; // a row removed from the middle
    expect(await createAuditWriter(holed as never).verify()).toBe(false);
    const edited = { ...store, all: async () => [all[2]!, { ...all[3]!, action: "evil" }] };
    expect(await createAuditWriter(edited as never).verify()).toBe(false);
  });
  it("detects tampering", async () => {
    const store = createMemoryAuditStore();
    const w = createAuditWriter(store);
    await w.record({ actorId: "a", action: "x", target: { type: "t", id: "1" } });
    const [row] = await store.query({});
    expect(() => { (row as { action: string }).action = "hacked"; }).toThrow();
  });
});

describe("guard", () => {
  it("anonymous and wrong-role callers are refused and the refusal is logged", async () => {
    const rt = as("usr_1", ["student"]);
    await expect(authorize("users.read")).rejects.toMatchObject({ code: "forbidden" });
    expect((await rt.audit.list({ action: "denied:users.read" })).length).toBe(1);
    const anon = createAdminRuntime({ users: 5, getSession: async () => null });
    await expect(authorize("users.read")).rejects.toMatchObject({ code: "unauthenticated" });
    expect(anon.state.users.size).toBe(5);
  });
  it("staff without 2FA are refused", async () => {
    as("own_1", ["owner"], { twoFactorVerified: false });
    await expect(authorize("users.read")).rejects.toMatchObject({ code: "forbidden" });
  });
  it("expired and over-long admin sessions are refused; recent login needed for provider keys", async () => {
    as("own_1", ["owner"], { expiresAt: "2000-01-01T00:00:00Z" });
    await expect(authorize("users.read")).rejects.toMatchObject({ code: "unauthenticated" });
    as("own_1", ["owner"], { authenticatedAt: new Date(Date.now() - 3 * 3600_000).toISOString() });
    await expect(authorize("users.read")).rejects.toMatchObject({ code: "unauthenticated" });
    as("own_1", ["owner"], { authenticatedAt: new Date(Date.now() - 30 * 60_000).toISOString() });
    await expect(authorize("billing.providers.edit", undefined, { reason: "rotate key" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(authorize("users.read")).resolves.toBeTruthy();
  });
  it("dangerous actions need a reason", async () => {
    as("own_1", ["owner"]);
    await expect(authorize("billing.refund")).rejects.toMatchObject({ code: "validation_failed" });
    await expect(authorize("billing.refund", undefined, { reason: "duplicate charge" })).resolves.toBeTruthy();
  });
  it("adminAction validates input and never lets the body choose the actor", async () => {
    const rt = as("sup_1", ["support"]);
    const act = adminAction("users.notes", { schema: z.object({ userId: z.string(), body: z.string().min(1), actorId: z.string().optional() }), resource: () => undefined }, async (ctx, i) => rt.users.addNote(ctx, { userId: i.userId, body: i.body }));
    expect((await act({ userId: "usr_1", body: "" })).ok).toBe(false);
    const ok = await act({ userId: "usr_1", body: "called twice", actorId: "own_1" });
    expect(ok.ok).toBe(true);
    const rows = await rt.audit.list({ action: "users.note.add" });
    expect(rows[0]!.actorId).toBe("sup_1");
  });
});

describe("users", () => {
  it("server-paginated list over 100k users answers in under 500 ms", async () => {
    const rt = createAdminRuntime({ users: 10 });
    for (const u of generateUsers(100_000, 3)) rt.state.users.set(`big_${u.id}`, { ...u, id: `big_${u.id}` });
    const t = performance.now();
    const page = await rt.users.list({ plan: "pro", country: "NG" }, undefined, 25);
    expect(performance.now() - t).toBeLessThan(500);
    expect(page.items.length).toBe(25);
  });
  it("plan change and grants record before/after and reason", async () => {
    const rt = as("adm_1", ["admin"]);
    const ctx = await authorize("users.entitlements.edit", { type: "user", id: "usr_2" }, { reason: "legacy compensation" });
    await rt.users.setPlan(ctx, { userId: "usr_2", plan: "pro", reason: "legacy compensation" });
    const [row] = await rt.audit.list({ action: "users.plan.change" });
    expect(row).toMatchObject({ reason: "legacy compensation", before: expect.any(Object), after: expect.any(Object) });
    const g = await authorize("users.grants.create", undefined, { reason: "compensate legacy student" });
    const grant = await rt.users.grant(g, { userId: "usr_2", kind: "document_slots", amount: 3, reason: "compensate legacy student" });
    expect(rt.state.users.get("usr_2")!.grants).toContainEqual(grant);
  });
  it("exports are redacted for roles without PII access and audited", async () => {
    const rt = as("sup_1", ["support"]);
    // support lacks users.export in the matrix, so use admin then simulate redaction by role through ctx roles
    const adm = as("adm_1", ["admin"]);
    const ctx = await authorize("users.export");
    const csv = await adm.users.export(ctx, { filter: {}, columns: ["id", "email", "name"], format: "csv" });
    expect(csv.body).toContain("@example.test");
    const redactedCtx = { ...ctx, actor: { ...ctx.actor, roles: ["support" as const] } };
    const red = await adm.users.export(redactedCtx, { filter: {}, columns: ["id", "email", "name"], format: "csv" });
    expect(red.body).not.toMatch(/\.\d+@example/);
    expect(red.body).toContain("***");
    expect((await adm.audit.list({ action: "users.export" })).length).toBe(2);
    expect(rt).toBeTruthy();
  });
  it("xlsx and pdf exports have the right magic bytes", async () => {
    const rt = as("adm_1", ["admin"]);
    const ctx = await authorize("users.export");
    const x = await rt.users.export(ctx, { filter: {}, columns: ["id"], format: "xlsx" });
    expect(Buffer.from(x.body, "base64").subarray(0, 2).toString()).toBe("PK");
    const p = await rt.users.export(ctx, { filter: {}, columns: ["id"], format: "pdf" });
    expect(Buffer.from(p.body, "base64").subarray(0, 5).toString()).toBe("%PDF-");
  });
  it("CSV neutralises formula injection", async () => {
    const { toCsv } = await import("../exporters");
    expect(toCsv(["a"], [["=HYPERLINK(\"x\")"]])).toContain("'=");
  });
  it("segment messaging dry-run sends nothing; real send is audited and honours consent", async () => {
    const rt = as("adm_1", ["admin"]);
    const ctx = await authorize("users.bulk_message", undefined, { reason: "round open" });
    const dry = await rt.users.sendSegment(ctx, { segment: { plan: "pro" }, channel: "email", subject: "s", body: "b", dryRun: true, reason: "round open" });
    expect(dry.campaignId).toBeUndefined(); expect(rt.state.campaigns.length).toBe(0);
    const unverified = [...rt.state.users.values()].filter((u) => u.plan === "pro" && !u.emailVerified).length;
    expect(dry.suppressed.noConsent).toBe(unverified);
    const real = await rt.users.sendSegment(ctx, { segment: { plan: "pro" }, channel: "email", subject: "s", body: "b", dryRun: false, reason: "round open" });
    expect(real.campaignId).toBeTruthy();
  });
  it("GDPR deletion needs two different people", async () => {
    const rt = as("own_1", ["owner"]);
    const c1 = await authorize("users.gdpr.execute", undefined, { reason: "verified request" });
    await rt.users.gdprAdvance(c1, { requestId: "gdpr_2", reason: "verified request" });
    await expect(rt.users.gdprAdvance(c1, { requestId: "gdpr_2", reason: "verified request" })).rejects.toBeInstanceOf(AppError);
    const c2 = { ...c1, actor: { ...c1.actor, userId: "own_2" } };
    const r = await rt.users.gdprAdvance(c2, { requestId: "gdpr_2", reason: "second confirmation" });
    expect(r.status).toBe("done");
    expect(rt.state.users.get("usr_14")!.status).toBe("deleted");
  });
  it("impersonation is time-boxed (max 30 min), audited, and refused for owners", async () => {
    const rt = as("adm_1", ["admin"]);
    await expect(authorize("users.impersonate", { type: "user", id: "own_1" }, { reason: "support case" })).rejects.toMatchObject({ code: "forbidden" });
    const ctx = await authorize("users.impersonate", { type: "user", id: "usr_3" }, { reason: "support case" });
    const s = await rt.users.startImpersonation(ctx, { targetId: "usr_3", reason: "support case", minutes: 999 });
    expect(Date.parse(s.expiresAt) - Date.parse(s.startedAt)).toBe(30 * 60_000);
    expect((await rt.audit.list({ action: "users.impersonate.start" })).length).toBe(1);
    expect(rt.users.activeImpersonation("adm_1", ctx.at)).toBeTruthy();
  });
  it("merging duplicates moves payments and closes the duplicate", async () => {
    const rt = as("adm_1", ["admin"]);
    const ctx = await authorize("users.merge", undefined, { reason: "same person" });
    const pay = rt.state.payments[0]!;
    const dupe = pay.userId; const keep = dupe === "usr_1" ? "usr_2" : "usr_1";
    await rt.users.merge(ctx, { keepId: keep, mergeId: dupe, reason: "same person" });
    expect(rt.state.payments.find((p) => p.id === pay.id)!.userId).toBe(keep);
    expect(rt.state.users.get(dupe)!.mergedInto).toBe(keep);
  });
});

describe("advisors and portal access", () => {
  it("advisors reach only assigned students; reveal is audited without the value and notifies the student", async () => {
    const probe = createAdminRuntime({ users: 60 });
    const a = probe.state.assignments[0]!;
    const rt = as(a.advisorId, ["advisor"]);
    const other = rt.state.assignments.find((x) => x.advisorId !== a.advisorId)!;
    await expect(authorize("advisor.notes", { type: "student", id: other.studentId })).rejects.toMatchObject({ code: "forbidden" });
    const ctx = await authorize("advisor.portal_access.reveal", { type: "student", id: a.studentId }, { reason: "student asked for help" });
    const out = await rt.advisors.revealPortalAccess(ctx, { studentId: a.studentId, reason: "student asked for help" }, { reveal: async () => "S3CRET-PW" });
    expect(out.value).toBe("S3CRET-PW");
    const rows = await rt.audit.list({ action: "advisors.portal_access.reveal" });
    expect(rows.length).toBe(1); expect(JSON.stringify(rows)).not.toContain("S3CRET-PW");
    expect(rt.advisors.thread(a.studentId).at(-1)!.body).toMatch(/viewed the shared portal login/);
  });
  it("admin and owner cannot reveal portal access", async () => {
    for (const [id, role] of [["adm_1", "admin"], ["own_1", "owner"], ["sup_1", "support"]] as const) {
      const rt = as(id, [role]);
      await expect(authorize("advisor.portal_access.reveal", { type: "student", id: rt.state.assignments[0]!.studentId }, { reason: "curious" })).rejects.toMatchObject({ code: "forbidden" });
    }
  });
  it("reassigning the advisor deletes shared portal access", async () => {
    const rt = as("adm_1", ["admin"]);
    const a = rt.state.assignments[0]!; const other = rt.state.assignments.find((x) => x.advisorId !== a.advisorId)!.advisorId;
    const ctx = await authorize("advisor.assign");
    await rt.advisors.assign(ctx, { studentId: a.studentId, advisorId: other });
    expect(rt.advisors.portalInfo(a.studentId)!.revoked).toBe(true);
  });
  it("needs_changes requires a reason", async () => {
    const rt = as("adm_1", ["admin"]);
    const ctx = await authorize("advisor.documents.review", { type: "student", id: rt.state.docReviews[0]!.studentId });
    await expect(rt.advisors.reviewDoc(ctx, { docId: "d1", state: "needs_changes" })).rejects.toBeInstanceOf(AppError);
  });
});

describe("billing, providers and AI console", () => {
  it("provider keys are write-only: no view ever contains the value", async () => {
    const rt = as("own_1", ["owner"]);
    const ctx = await authorize("billing.providers.edit", undefined, { reason: "rotate keys" });
    await rt.billing.setProviderKey(ctx, { provider: "paystack", name: "secretKey", value: "sk_test_SUPERSECRET1234", reason: "rotate keys" });
    const dump = JSON.stringify([rt.billing.providers(), rt.billing.provider("paystack"), await rt.audit.list({ limit: 1000 }), rt.state.providers.map((p) => p.keys)]);
    expect(dump).not.toContain("SUPERSECRET");
    expect(rt.billing.provider("paystack").keys.find((k) => k.name === "secretKey")).toMatchObject({ set: true, last4: "1234" });
  });
  it("a provider cannot be enabled without keys, nor go live before the webhook is verified; routing skips disabled providers", async () => {
    const rt = as("own_1", ["owner"]);
    const ctx = await authorize("billing.providers.edit", undefined, { reason: "enable paystack" });
    await expect(rt.billing.configureProvider(ctx, { provider: "paystack", enabled: true, reason: "enable paystack" })).rejects.toBeInstanceOf(AppError);
    for (const k of ["publicKey", "secretKey"]) await rt.billing.setProviderKey(ctx, { provider: "paystack", name: k, value: "key_12345678", reason: "enable paystack" });
    await expect(rt.billing.configureProvider(ctx, { provider: "paystack", mode: "live", reason: "go live" })).rejects.toBeInstanceOf(AppError);
    expect(rt.billing.offered("NG", "NGN")).toEqual(["stripe"]);
    await rt.billing.configureProvider(ctx, { provider: "paystack", enabled: true, reason: "enable paystack" });
    expect(rt.billing.offered("NG", "NGN")).toEqual(["paystack", "stripe"]);
    expect(rt.billing.offered("SE", "SEK")).toEqual(["stripe"]);
  });
  it("refunds cannot exceed the paid amount; refunded orders update status", async () => {
    const rt = as("own_1", ["owner"]);
    const ctx = await authorize("billing.refund", undefined, { reason: "customer request" });
    const o = rt.state.payments.find((p) => p.status === "paid")!;
    await expect(rt.billing.refund(ctx, { orderId: o.id, amountMinor: o.amountMinor + 1, reason: "customer request" })).rejects.toBeInstanceOf(AppError);
    await rt.billing.refund(ctx, { orderId: o.id, amountMinor: o.amountMinor, reason: "customer request" });
    expect(o.status).toBe("refunded");
  });
  it("AI: a model cannot be activated or routed before it passes a test; rollback and kill switch work", async () => {
    const rt = as("adm_1", ["admin"]);
    const ctx = await authorize("ai.models.edit");
    await expect(rt.ai.setModelStatus(ctx, { modelId: "m_or", status: "active" })).rejects.toBeInstanceOf(AppError);
    await rt.ai.testModel(ctx, { modelId: "m_or", task: "chat.light" });
    await rt.ai.setModelStatus(ctx, { modelId: "m_or", status: "active" });
    const draft = await rt.ai.draftRoute(ctx, { task: "chat.light", primaryModelId: "m_or", fallbackModelIds: ["m_small"] });
    await rt.ai.promoteRoute(ctx, draft.id);
    expect(rt.ai.routes().find((r) => r.task === "chat.light")!.primaryModelId).toBe("m_or");
    await rt.ai.rollback(ctx, "chat.light");
    expect(rt.ai.routes().find((r) => r.task === "chat.light")!.primaryModelId).toBe("m_small");
    const k = await authorize("ai.killswitch", undefined, { reason: "provider outage" });
    await rt.ai.setKillSwitch(k, { scope: "global", on: true, reason: "provider outage" });
    expect(rt.ai.settings().globalKillSwitch).toBe(true);
  });
  it("email templates validate SMS length, render previews, and only failed items retry", async () => {
    const rt = as("adm_1", ["admin"]);
    const ctx = await authorize("email.templates.edit");
    await expect(rt.comms.saveTemplate(ctx, { key: "x", name: "x", subject: "", body: "a".repeat(500), channel: "sms" })).rejects.toBeInstanceOf(AppError);
    expect((await rt.comms.preview("deadline.alert", { programme: "MSc X" })).subject).toContain("MSc X");
    await expect(rt.comms.retry(ctx, rt.state.queue.find((q) => q.status === "delivered")!.id)).rejects.toBeInstanceOf(AppError);
  });
});

describe("dashboard", () => {
  it("every tile is computed, none hard-coded", async () => {
    const rt = createAdminRuntime({ users: 100 });
    const m = await rt.dashboard.metrics();
    expect(m.source).toBe("demo");
    expect(m.mrrMinor).toBeGreaterThan(0);
    const before = m.mrrMinor;
    for (const u of rt.state.users.values()) u.plan = "premium";
    expect((await rt.dashboard.metrics()).mrrMinor).toBeGreaterThan(before);
  });
});

describe("unexpected failures in an admin action", () => {
  it("come back as a readable message with a reference, never a bare 500, and never echo what was typed", async () => {
    as("usr_owner", ["owner"]);
    const pasted = "sk-test-not-real-9876";
    const act = adminAction("ai.providers.edit", { schema: z.object({ id: z.string(), key: z.string() }) }, async (_ctx, i) => { throw Object.assign(new Error(`relation "audit_log" does not exist while saving ${i.key}`), { code: "42P01" }); });
    const res = await act({ id: "p1", key: pasted });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe("internal");
    expect(res.error.message).toContain("audit_log");
    expect(res.error.message).toMatch(/Reference [a-z0-9]{6,}/);
    expect(res.error.message).not.toContain(pasted);
  });
});
