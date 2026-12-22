/**
 * Legacy enum -> v2 mapping (LEGACY_PARITY section C). Pure functions, no I/O.
 * Legacy values arrive as whatever MySQL/the dump gives: number, numeric string, boolean, text or null.
 * Every mapper returns `flags` for anything that needs admin review; nothing is guessed silently.
 */

export type Raw = string | number | boolean | null | undefined;

export interface Mapped<T> {
  value: T;
  /** review flags, e.g. "boolean_like", "unknown_value" */
  flags: string[];
}

const norm = (v: Raw): string => (v === null || v === undefined ? "" : String(v).trim().toLowerCase());
const ok = <T>(value: T, flags: string[] = []): Mapped<T> => ({ value, flags });

// ───────── programs.status ─────────
export type EditionStatusHint = "derive" | "archived";
export interface ProgramStatusMapped {
  reviewStatus: "draft" | "in_review" | "published";
  /** "derive": compute expected/open/closed from deadlines; "archived": inactive legacy rows */
  editionStatus: EditionStatusHint;
}

/** 0 active -> published; 1 inactive -> archived; 3 pending -> in_review; also 'active', booleans (default true). */
export function mapProgramStatus(raw: Raw): Mapped<ProgramStatusMapped> {
  const s = norm(raw);
  if (typeof raw === "boolean") {
    return ok(raw ? { reviewStatus: "published", editionStatus: "derive" } : { reviewStatus: "published", editionStatus: "archived" }, ["boolean_status"]);
  }
  switch (s) {
    case "0":
    case "active":
      return ok({ reviewStatus: "published", editionStatus: "derive" }, s === "0" ? ["boolean_like"] : []);
    case "1":
    case "inactive":
      return ok({ reviewStatus: "published", editionStatus: "archived" }, s === "1" ? ["boolean_like"] : []);
    case "3":
    case "pending":
      return ok({ reviewStatus: "in_review", editionStatus: "derive" });
    default:
      return ok({ reviewStatus: "draft", editionStatus: "derive" }, ["unknown_value"]);
  }
}

// ───────── applications: status / stage / progress / track / payment_id ─────────
/** Legacy concierge progress 1-6. Names are INFERRED from the officer workflow; confirm against the dump. */
export const PROGRESS_STAGES = ["account_created", "documents", "programmes_ranked", "submitted", "fees_paid", "admitted"] as const;
export type ProgressStage = (typeof PROGRESS_STAGES)[number];

export interface ApplicationMapped {
  guideStatus: "active" | "completed" | "archived";
  /** v2 step keys to mark completed in the new guide (stage-derived, never invented beyond the stage) */
  completedStages: ProgressStage[];
  stage: ProgressStage | null;
}

export function mapApplication(input: { status: Raw; stage: Raw; progress: Raw }): Mapped<ApplicationMapped> {
  const flags: string[] = [];
  const p = Number.parseInt(norm(input.progress) || norm(input.stage), 10);
  let stage: ProgressStage | null = null;
  if (Number.isFinite(p) && p >= 1 && p <= 6) stage = PROGRESS_STAGES[p - 1]!;
  else if (norm(input.progress) || norm(input.stage)) flags.push("unknown_progress");
  const active = ["1", "true", "active"].includes(norm(input.status));
  const completedStages = stage ? PROGRESS_STAGES.slice(0, PROGRESS_STAGES.indexOf(stage) + 1) : [];
  const guideStatus = stage === "admitted" ? "completed" : active || stage ? "active" : "archived";
  return ok({ guideStatus, completedStages: [...completedStages], stage }, flags);
}

export type PlanKey = "free" | "pro" | "premium";
export interface TrackMapped {
  planKey: PlanKey;
  advisorGuided: boolean;
  /** true when the legacy row is a paid, officer-led case that may still be in flight */
  conciergeCase: boolean;
}

/** track: self-service | adviser | premium. payment_id 'self-service' means no paid order. */
export function mapTrack(input: { track: Raw; paymentId: Raw }): Mapped<TrackMapped> {
  const t = norm(input.track);
  const selfServicePayment = norm(input.paymentId) === "self-service" || norm(input.paymentId) === "";
  if (t === "self-service" || t === "") {
    return ok({ planKey: "free", advisorGuided: false, conciergeCase: false }, t === "" ? ["track_missing"] : []);
  }
  if (t === "adviser" || t === "advisor" || t === "premium") {
    return ok({ planKey: "premium", advisorGuided: true, conciergeCase: true }, selfServicePayment ? ["paid_track_without_payment"] : []);
  }
  return ok({ planKey: "free", advisorGuided: false, conciergeCase: false }, ["unknown_track"]);
}

/** In flight = officer-led case that has not reached the final stage; only these may import a portal login. */
export function isInFlight(track: TrackMapped, app: ApplicationMapped): boolean {
  return track.conciergeCase && app.guideStatus === "active" && app.stage !== "admitted";
}

// ───────── payment_orders.status ─────────
export type OrderStatus = "pending" | "paid" | "failed" | "refunded" | "partially_refunded" | "disputed";

/** 'incomplete' | 'completed' (code sometimes queries 'complete'); also booleans. Orders are kept as history. */
export function mapPaymentStatus(raw: Raw): Mapped<OrderStatus> {
  if (typeof raw === "boolean") return ok(raw ? "paid" : "pending", ["boolean_status"]);
  const s = norm(raw);
  if (["completed", "complete", "paid", "success", "succeeded", "1"].includes(s)) return ok("paid", s === "1" ? ["boolean_like"] : []);
  if (["incomplete", "pending", "0", ""].includes(s)) return ok("pending", s === "0" || s === "" ? ["boolean_like"] : []);
  if (["failed", "cancelled", "canceled"].includes(s)) return ok("failed");
  return ok("pending", ["unknown_value"]);
}

// ───────── users ─────────
export type UserStatus = "active" | "inactive" | "suspended" | "pending";

export function mapUserStatus(raw: Raw): Mapped<UserStatus> {
  const s = norm(raw);
  if (["active", "1", "true"].includes(s)) return ok("active");
  if (["inactive", "0", "false"].includes(s)) return ok("inactive");
  if (s === "suspended" || s === "banned") return ok("suspended");
  if (s === "pending") return ok("pending");
  if (s === "") return ok("active", ["status_missing"]);
  return ok("active", ["unknown_value"]);
}

export type RoleKey = "student" | "advisor" | "catalog_contributor" | "admin";

const ROLE_ALIASES: Record<string, RoleKey> = {
  "": "student", user: "student", student: "student", "0": "student",
  officer: "advisor", case_officer: "advisor", "case officer": "advisor", adviser: "advisor", advisor: "advisor",
  data_analyst: "catalog_contributor", "data analyst": "catalog_contributor", analyst: "catalog_contributor",
  admin: "admin", administrator: "admin", "1": "admin", super_admin: "admin", superadmin: "admin",
};

/**
 * Legacy `role` (string or number), `isAdmin` and `adminAccess` can disagree. Rules:
 *  - never grant `owner` automatically (adminAccess only adds flag "owner_review");
 *  - if they disagree, grant the LEAST privilege and flag "role_conflict" for an admin to resolve.
 */
export function mapUserRole(input: { role: Raw; isAdmin: Raw; adminAccess: Raw }): Mapped<RoleKey> {
  const flags: string[] = [];
  const roleKey = norm(input.role);
  const fromRole = ROLE_ALIASES[roleKey];
  if (fromRole === undefined) flags.push("unknown_role");
  const isAdmin = ["1", "true"].includes(norm(input.isAdmin));
  const adminAccess = ["1", "true"].includes(norm(input.adminAccess));
  if (adminAccess) flags.push("owner_review");

  const adminish = isAdmin || adminAccess;
  const base: RoleKey = fromRole ?? "student";
  if (base === "advisor" || base === "catalog_contributor") {
    if (adminish) flags.push("staff_with_admin_flag"); // keep the staff role (least privilege), admin reviews
    return ok(base, flags);
  }
  if (base === "admin") {
    if (!adminish) flags.push("role_conflict"); // role says admin, flags say no: least privilege
    return ok(adminish ? "admin" : "student", flags);
  }
  if (adminish) flags.push("role_conflict"); // flags say admin, role says student: least privilege
  return ok("student", flags);
}

// ───────── study_destinations.status ─────────
export function mapDestinationStatus(raw: Raw): Mapped<"active" | "inactive"> {
  const s = norm(raw);
  if (s === "1" || s === "true" || s === "active") return ok("active");
  if (s === "0" || s === "false" || s === "inactive") return ok("inactive");
  return ok("inactive", ["unknown_value"]);
}

// ───────── other enums listed in LEGACY_PARITY C ─────────
export function mapBlogStatus(raw: Raw): Mapped<"draft" | "published" | "archived"> {
  const s = norm(raw);
  if (s === "draft" || s === "published" || s === "archived") return ok(s);
  return ok("draft", ["unknown_value"]);
}

export function mapPromotionSubmissionStatus(raw: Raw): Mapped<"pending" | "approved" | "rejected"> {
  const s = norm(raw);
  if (s === "pending" || s === "approved" || s === "rejected") return ok(s);
  return ok("pending", ["unknown_value"]);
}

// ───────── entitlements (honour unexpired paid access, ignore credits) ─────────
export interface EntitlementMapped {
  planKey: PlanKey;
  status: "active" | "expired";
  currentPeriodEnd: Date | null;
}

/**
 * Legacy `subscription_tier` + `subscription_expires_at` -> v2 plan with remaining term.
 * Legacy credits (`credits`, `credit_plan`, totals) are deliberately NOT inputs: they are ignored; the owner
 * compensates students with the admin grant tool after the upgrade.
 */
export function mapEntitlement(input: { tier: Raw; expiresAt: Date | null; now: Date }): Mapped<EntitlementMapped> {
  const t = norm(input.tier);
  const flags: string[] = [];
  let planKey: PlanKey = "free";
  if (t === "premium") planKey = "premium";
  else if (["pro", "paid", "plus", "basic", "standard"].includes(t)) planKey = "pro";
  else if (t !== "free" && t !== "") flags.push("unknown_tier");
  if (planKey === "free") return ok({ planKey, status: "active", currentPeriodEnd: null }, flags);
  const live = input.expiresAt !== null && input.expiresAt.getTime() > input.now.getTime();
  if (!live) return ok({ planKey: "free", status: "expired", currentPeriodEnd: input.expiresAt }, [...flags, "paid_access_expired"]);
  return ok({ planKey, status: "active", currentPeriodEnd: input.expiresAt }, flags);
}
