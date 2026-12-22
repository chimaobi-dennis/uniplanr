import { describe, expect, it } from "vitest";
import {
  isInFlight, mapApplication, mapDestinationStatus, mapEntitlement, mapPaymentStatus, mapProgramStatus, mapTrack, mapUserRole, mapUserStatus,
} from "./enums";

describe("programs.status", () => {
  it.each([
    [0, "published", "derive"], ["0", "published", "derive"], ["active", "published", "derive"],
    [1, "published", "archived"], ["inactive", "published", "archived"],
    [3, "in_review", "derive"], ["pending", "in_review", "derive"],
  ])("%s -> %s/%s", (raw, review, edition) => {
    expect(mapProgramStatus(raw).value).toEqual({ reviewStatus: review, editionStatus: edition });
  });
  it("flags numeric 0/1 as boolean-like and unknowns for review", () => {
    expect(mapProgramStatus(0).flags).toContain("boolean_like");
    expect(mapProgramStatus("weird").flags).toContain("unknown_value");
    expect(mapProgramStatus(true).value.reviewStatus).toBe("published");
    expect(mapProgramStatus(null).value.reviewStatus).toBe("draft");
  });
});

describe("applications", () => {
  it("maps progress 1-6 to stages and completes the guide at the last one", () => {
    const m = mapApplication({ status: 1, stage: "3", progress: null });
    expect(m.value.stage).toBe("programmes_ranked");
    expect(m.value.completedStages).toEqual(["account_created", "documents", "programmes_ranked"]);
    expect(m.value.guideStatus).toBe("active");
    expect(mapApplication({ status: 1, stage: null, progress: "6" }).value.guideStatus).toBe("completed");
  });
  it("flags unknown progress and archives empty inactive rows", () => {
    expect(mapApplication({ status: 1, stage: null, progress: "9" }).flags).toContain("unknown_progress");
    expect(mapApplication({ status: 0, stage: null, progress: null }).value.guideStatus).toBe("archived");
  });
  it("maps tracks and payment_id", () => {
    expect(mapTrack({ track: "self-service", paymentId: "self-service" }).value).toEqual({ planKey: "free", advisorGuided: false, conciergeCase: false });
    expect(mapTrack({ track: "adviser", paymentId: "pi_1" }).value.planKey).toBe("premium");
    expect(mapTrack({ track: "premium", paymentId: "self-service" }).flags).toContain("paid_track_without_payment");
    expect(mapTrack({ track: "mystery", paymentId: null }).flags).toContain("unknown_track");
  });
  it("only unfinished concierge cases are in flight", () => {
    const trk = mapTrack({ track: "premium", paymentId: "x" }).value;
    expect(isInFlight(trk, mapApplication({ status: 1, stage: null, progress: "4" }).value)).toBe(true);
    expect(isInFlight(trk, mapApplication({ status: 1, stage: null, progress: "6" }).value)).toBe(false);
    expect(isInFlight(mapTrack({ track: "self-service", paymentId: null }).value, mapApplication({ status: 1, stage: null, progress: "2" }).value)).toBe(false);
  });
});

describe("payment status", () => {
  it.each([["completed", "paid"], ["complete", "paid"], ["incomplete", "pending"], [true, "paid"], [false, "pending"], ["failed", "failed"]])(
    "%s -> %s", (raw, out) => expect(mapPaymentStatus(raw as never).value).toBe(out),
  );
  it("flags unknown values", () => expect(mapPaymentStatus("???").flags).toContain("unknown_value"));
});

describe("users", () => {
  it("maps status", () => {
    expect(mapUserStatus("suspended").value).toBe("suspended");
    expect(mapUserStatus("pending").value).toBe("pending");
    expect(mapUserStatus(null).flags).toContain("status_missing");
  });
  it("maps role/isAdmin/adminAccess with least privilege on conflict and never owner", () => {
    expect(mapUserRole({ role: "student", isAdmin: 0, adminAccess: 0 }).value).toBe("student");
    expect(mapUserRole({ role: "admin", isAdmin: 1, adminAccess: 0 }).value).toBe("admin");
    const conflict = mapUserRole({ role: "student", isAdmin: 1, adminAccess: 0 });
    expect(conflict.value).toBe("student");
    expect(conflict.flags).toContain("role_conflict");
    expect(mapUserRole({ role: "admin", isAdmin: 0, adminAccess: 0 }).flags).toContain("role_conflict");
    const superAdmin = mapUserRole({ role: "admin", isAdmin: 1, adminAccess: 1 });
    expect(superAdmin.value).toBe("admin");
    expect(superAdmin.flags).toContain("owner_review");
    expect(mapUserRole({ role: "case_officer", isAdmin: 0, adminAccess: 0 }).value).toBe("advisor");
    expect(mapUserRole({ role: "data_analyst", isAdmin: 0, adminAccess: 0 }).value).toBe("catalog_contributor");
    expect(mapUserRole({ role: "ceo", isAdmin: 0, adminAccess: 0 }).flags).toContain("unknown_role");
  });
});

describe("destinations", () => {
  it("maps '1'/'0'", () => {
    expect(mapDestinationStatus("1").value).toBe("active");
    expect(mapDestinationStatus("0").value).toBe("inactive");
    expect(mapDestinationStatus("x").flags).toContain("unknown_value");
  });
});

describe("entitlements", () => {
  const now = new Date("2027-01-01T00:00:00Z");
  it("honours unexpired paid access with the remaining term", () => {
    const m = mapEntitlement({ tier: "premium", expiresAt: new Date("2027-06-01T00:00:00Z"), now });
    expect(m.value).toEqual({ planKey: "premium", status: "active", currentPeriodEnd: new Date("2027-06-01T00:00:00Z") });
  });
  it("drops expired access to free", () => {
    const m = mapEntitlement({ tier: "pro", expiresAt: new Date("2026-06-01T00:00:00Z"), now });
    expect(m.value.planKey).toBe("free");
    expect(m.flags).toContain("paid_access_expired");
  });
  it("ignores legacy credits entirely (they are not an input)", () => {
    const m = mapEntitlement({ tier: "free", expiresAt: null, now, credits: 9999 } as never);
    expect(JSON.stringify(m)).not.toContain("9999");
    expect(m.value.planKey).toBe("free");
  });
});
