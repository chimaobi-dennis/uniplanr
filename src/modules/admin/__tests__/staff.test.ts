import { describe, expect, it } from "vitest";
import { authorize, adminAction } from "../guard";
import { createAdminRuntime, type AdminRuntime } from "../runtime";
import type { AdminSession } from "../guard";
import type { Role } from "@/contracts";
import { z } from "zod";

const session = (userId: string, roles: Role[]): AdminSession => ({ id: "s", userId, anonymousId: null, roles, twoFactorVerified: true, expiresAt: "2099-01-01T00:00:00Z", authenticatedAt: new Date().toISOString(), ip: "127.0.0.1" } as AdminSession);
const as = (userId: string, roles: Role[]): AdminRuntime => createAdminRuntime({ users: 30, getSession: async () => session(userId, roles) });
const reason = "Quarterly access review";

describe("staff invites and role changes are owner-only and audited", () => {
  it("only the owner holds roles.assign; admins, catalogue managers and support are refused at the guard", async () => {
    for (const role of ["admin", "catalog_manager", "support", "advisor", "content_editor", "student"] as const) {
      as("actor_1", [role]);
      await expect(authorize("roles.assign", { type: "user", id: "usr_1" }, { reason })).rejects.toMatchObject({ code: "forbidden" });
    }
    as("own_1", ["owner"]);
    await expect(authorize("roles.assign", { type: "user", id: "usr_1" }, { reason })).resolves.toBeTruthy();
  });
  it("a reason is required for a role change", async () => {
    as("own_1", ["owner"]);
    await expect(authorize("roles.assign", { type: "user", id: "usr_1" })).rejects.toMatchObject({ code: "validation_failed" });
  });
  it("the service itself refuses staff invites and role edits from a non-owner (defence in depth)", async () => {
    const rt = as("adm_1", ["admin"]);
    const ctx = await authorize("users.invite");
    await expect(rt.users.invite(ctx, { email: "new.staff@example.test", name: "New Staff", roles: ["admin"] })).rejects.toMatchObject({ code: "forbidden" });
    await expect(rt.users.changeRoles(ctx, { userId: "usr_1", roles: ["support"], reason })).rejects.toMatchObject({ code: "forbidden" });
    // a plain student invite still works for support-level staff
    await expect(rt.users.invite(ctx, { email: "student.new@example.test", name: "Student New" })).resolves.toBeTruthy();
  });
  it("an owner invites staff with a role, and the audit entry records who got which role and why", async () => {
    const rt = as("own_1", ["owner"]);
    const act = adminAction("roles.assign", { schema: z.object({ email: z.email(), role: z.enum(["support", "admin"]), reason: z.string().min(5) }), resource: (i) => ({ type: "user", id: i.email }) },
      (ctx, i) => rt.users.invite(ctx, { email: i.email, name: "Staffer", roles: [i.role] }));
    const res = await act({ email: "support.new@example.test", role: "support", reason });
    expect(res.ok).toBe(true);
    const row = [...rt.state.users.values()].find((u) => u.email === "support.new@example.test");
    expect(row?.roles).toContain("support");
    const entries = await rt.audit.list({ action: "users.invite" });
    expect(entries.at(-1)).toMatchObject({ actorId: "own_1" });
    expect(JSON.stringify(entries.at(-1)?.after)).toContain("support");
  });
  it("an owner changes someone else's role (audited with before and after) but not their own", async () => {
    const rt = as("own_1", ["owner"]);
    const target = [...rt.state.users.values()].find((u) => !u.roles.includes("owner") && u.status === "active")!;
    const ctx = await authorize("roles.assign", { type: "user", id: target.id }, { reason });
    await rt.users.changeRoles(ctx, { userId: target.id, roles: ["catalog_manager"], reason });
    const e = (await rt.audit.list({ action: "roles.assign" })).at(-1)!;
    expect(e).toMatchObject({ actorId: "own_1" });
    expect(JSON.stringify(e.after)).toContain("catalog_manager");
    expect(e.reason).toBe(reason);
    await expect(rt.users.changeRoles(ctx, { userId: "own_1", roles: ["student"], reason })).rejects.toMatchObject({ code: "forbidden" });
  });
});
