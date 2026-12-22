import { describe, expect, it } from "vitest";
import type { Actor, Role } from "@/contracts";
import { can } from "../can";
import { PERMISSIONS, ROLE_PERMISSIONS } from "../permissions";
import { createAdminRuntime } from "../runtime";

const ROLES: Role[] = ["student", "advisor", "support", "content_editor", "catalog_contributor", "catalog_manager", "admin", "owner"];
const actor = (role: Role, userId = "u_actor"): Actor => ({ userId, anonymousId: null, roles: [role] });

describe("RBAC matrix: every permission x every role", () => {
  const rt = createAdminRuntime({ users: 20 });
  for (const role of ROLES) {
    for (const p of PERMISSIONS) {
      const expected = ROLE_PERMISSIONS[role].includes(p);
      it(`${role} ${expected ? "may" : "may not"} ${p}`, async () => {
        // resource given so resource-scoped permissions are evaluated on role first
        const resource = p.startsWith("advisor.") ? { type: "student", id: "usr_none" } : p === "users.impersonate" ? { type: "user", id: "usr_1" } : undefined;
        const ok = await can(actor(role), p, resource, rt.facts);
        if (!expected) expect(ok).toBe(false);
        if (expected && !resource && !(role === "advisor" && p === "users.notes")) expect(ok).toBe(true);
      });
    }
  }
  it("anonymous actors can do nothing", async () => {
    for (const p of PERMISSIONS) expect(await can({ userId: null, anonymousId: "a", roles: [] }, p)).toBe(false);
  });
});

describe("resource rules", () => {
  const rt = createAdminRuntime({ users: 60 });
  const a = rt.state.assignments[0]!;
  it("advisor acts only on assigned students", async () => {
    expect(await can(actor("advisor", a.advisorId), "advisor.notes", { type: "student", id: a.studentId }, rt.facts)).toBe(true);
    expect(await can(actor("advisor", a.advisorId), "advisor.notes", { type: "student", id: "usr_not_mine" }, rt.facts)).toBe(false);
    expect(await can(actor("advisor", a.advisorId), "advisor.notes", undefined, rt.facts)).toBe(false);
  });
  it("portal access reveal: assigned advisor only; never admin, owner or support", async () => {
    const res = { type: "student", id: a.studentId };
    expect(await can(actor("advisor", a.advisorId), "advisor.portal_access.reveal", res, rt.facts)).toBe(true);
    for (const r of ["admin", "owner", "support"] as Role[]) expect(await can(actor(r), "advisor.portal_access.reveal", res, rt.facts)).toBe(false);
    expect(await can(actor("advisor", "adv_other"), "advisor.portal_access.reveal", res, rt.facts)).toBe(false);
  });
  it("impersonation is blocked for owners, for self, and admins need an owner", async () => {
    expect(await can(actor("admin"), "users.impersonate", { type: "user", id: "own_1" }, rt.facts)).toBe(false);
    expect(await can(actor("owner", "own_1"), "users.impersonate", { type: "user", id: "own_1" }, rt.facts)).toBe(false);
    expect(await can(actor("admin"), "users.impersonate", { type: "user", id: "adm_1" }, rt.facts)).toBe(false);
    expect(await can(actor("admin"), "users.impersonate", { type: "user", id: "usr_1" }, rt.facts)).toBe(true);
  });
  it("an impersonating session cannot touch payments or billing", async () => {
    const imp: Actor = { userId: "u1", anonymousId: null, roles: ["admin"], impersonatedBy: "adm_1" };
    expect(await can(imp, "billing.refund")).toBe(false);
    expect(await can(imp, "payments.read")).toBe(false);
  });
  it("nobody changes their own roles", async () => {
    expect(await can(actor("owner", "own_1"), "roles.assign", { type: "user", id: "own_1" })).toBe(false);
  });
});

describe("isAssigned (public)", () => {
  it("is true only for the currently assigned advisor", async () => {
    const { isAssigned } = await import("../index");
    const rt = createAdminRuntime({ users: 60 });
    const { resetAdminRuntime } = await import("../runtime");
    resetAdminRuntime(rt);
    const a = rt.state.assignments[0]!;
    expect(await isAssigned(a.studentId, a.advisorId)).toBe(true);
    expect(await isAssigned(a.studentId, "adv_nobody")).toBe(false);
  });
});
