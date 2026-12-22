/**
 * Server-side guards. Every admin page, route handler and server action goes through one of:
 *   guardPage(permission, resource?)  — in a page/layout (redirect-safe, throws AppError)
 *   adminAction(permission, opts, fn) — server actions: validates input, requires a reason when the matrix says so,
 *                                       checks can(), runs fn, records the audit entry, returns a result object
 *   adminRoute(permission, fn)        — route handlers (JSON/CSV downloads)
 * The actor comes from the session only. Ids in URL/body are *targets*, never authority.
 * `src/modules/admin/__tests__/route-guards.test.ts` fails if any admin page/route/action file lacks one of these.
 */
import { AppError, type Actor, type Role, type Session } from "@/contracts";
import type { z } from "zod";
import type { AuditWriter } from "./audit";
import { can, canRole, decide, type Resource, type ResourceFacts } from "./can";
import { ADMIN_APP_ROLES, ADMIN_SESSION_MAX_MINUTES, REASON_REQUIRED, RECENT_LOGIN_MINUTES, RECENT_LOGIN_REQUIRED, TWO_FACTOR_ROLES, type AdminPermission } from "./permissions";
import { logger } from "@/lib/log/logger";

const AUTO_AUDITED_READS: ReadonlySet<string> = new Set(["audit.read", "billing.providers.read", "users.conversations.read", "users.documents.read"]);

export interface RequestInfo { ip?: string; userAgent?: string }
export interface AdminSession extends Session { /** Set by WS-B when the password/2FA was last entered. Optional until WS-B ships it. */ authenticatedAt?: string }

export interface GuardDeps {
  getSession: () => Promise<AdminSession | null>;
  getRequestInfo: () => Promise<RequestInfo>;
  facts: ResourceFacts;
  audit: AuditWriter;
  now: () => Date;
  /** Roles that may use the admin app at all (overridable in tests). */
  adminRoles?: readonly Role[];
}

const gg = globalThis as unknown as { __adminGuardDeps?: GuardDeps; __adminBootstrap?: () => void };
/** Wired once by `getAdminRuntime()`; tests call it with fakes. */
export function configureGuard(d: GuardDeps) { gg.__adminGuardDeps = d; }
/** runtime.ts registers a lazy initialiser so the first guard call in a fresh process wires everything. */
export function setGuardBootstrap(fn: () => void) { gg.__adminBootstrap = fn; }
function need(): GuardDeps { if (!gg.__adminGuardDeps) gg.__adminBootstrap?.(); if (!gg.__adminGuardDeps) throw new AppError("internal", "Admin guard is not configured"); return gg.__adminGuardDeps; }

export interface AdminContext {
  actor: Actor & { userId: string };
  session: AdminSession;
  ip?: string;
  at: string;
  audit: AuditWriter;
  /** Convenience: record a write with before/after and the reason from the request. */
  write(action: string, target: Resource, change?: { before?: unknown; after?: unknown }, reason?: string): Promise<void>;
  /** Record a sensitive read (viewing conversations, documents, exports…). */
  sensitiveRead(action: string, target: Resource, reason?: string): Promise<void>;
}

async function deny(code: "unauthenticated" | "forbidden", reason: string, permission: string, resource: Resource | undefined, actor?: Actor, info?: RequestInfo): Promise<never> {
  const d = need();
  await d.audit.recordDenied({ actorId: actor?.userId ?? "anonymous", action: `denied:${permission}`, target: resource ?? { type: "route", id: permission }, reason, ip: info?.ip });
  throw new AppError(code, code === "unauthenticated" ? "Sign in required" : "Not allowed", { details: { reason } });
}

/** Resolve and authorize the caller for `permission`. Throws AppError(unauthenticated|forbidden). */
export async function authorize(permission: AdminPermission, resource?: Resource, opts: { reason?: string; view?: boolean } = {}): Promise<AdminContext> {
  const d = need();
  const info = await d.getRequestInfo();
  const session = await d.getSession();
  if (!session?.userId) return deny("unauthenticated", "no_session", permission, resource, undefined, info);
  const actor: Actor & { userId: string } = { userId: session.userId, anonymousId: null, roles: session.roles };
  const now = d.now();
  if (Date.parse(session.expiresAt) <= now.getTime()) return deny("unauthenticated", "session_expired", permission, resource, actor, info);
  const adminRoles = d.adminRoles ?? ADMIN_APP_ROLES;
  if (!actor.roles.some((r) => adminRoles.includes(r))) return deny("forbidden", "not_staff", permission, resource, actor, info);
  if (actor.roles.some((r) => TWO_FACTOR_ROLES.includes(r)) && !session.twoFactorVerified) return deny("forbidden", "two_factor_required", permission, resource, actor, info);
  // Short admin sessions: refuse sessions older than the cap when the issuer tells us when they started.
  if (session.authenticatedAt && now.getTime() - Date.parse(session.authenticatedAt) > ADMIN_SESSION_MAX_MINUTES * 60_000) return deny("unauthenticated", "admin_session_too_old", permission, resource, actor, info);
  if (RECENT_LOGIN_REQUIRED.has(permission) && session.authenticatedAt && now.getTime() - Date.parse(session.authenticatedAt) > RECENT_LOGIN_MINUTES * 60_000) return deny("forbidden", "recent_login_required", permission, resource, actor, info);
  const decision = await decide(actor, permission, resource, d.facts);
  if (!decision.allowed) return deny("forbidden", decision.reason, permission, resource, actor, info);
  if (!opts.view && REASON_REQUIRED.has(permission) && !(opts.reason && opts.reason.trim().length >= 5)) {
    throw new AppError("validation_failed", "A reason (at least 5 characters) is required for this action", { details: { field: "reason" } });
  }
  const at = now.toISOString();
  // Sensitive page-level reads are audited automatically so a screen cannot forget (A2).
  if (AUTO_AUDITED_READS.has(permission)) await d.audit.recordSensitiveRead({ actorId: actor.userId, action: `read:${permission}`, target: resource ?? { type: "route", id: permission }, reason: opts.reason, ip: info.ip });
  return {
    actor, session, ip: info.ip, at, audit: d.audit,
    async write(action, target, change, reason) {
      await d.audit.record({ actorId: actor.userId, action, target, before: change?.before, after: change?.after, reason: reason ?? opts.reason, ip: info.ip });
    },
    async sensitiveRead(action, target, reason) {
      await d.audit.recordSensitiveRead({ actorId: actor.userId, action, target, reason: reason ?? opts.reason, ip: info.ip });
    },
  };
}

/** Layout-level: any signed-in staff member with 2FA. Pages still call guardPage with their own permission. */
export async function requireStaff(): Promise<{ actor: Actor & { userId: string }; session: AdminSession }> {
  const d = need();
  const info = await d.getRequestInfo();
  const session = await d.getSession();
  if (!session?.userId) return deny("unauthenticated", "no_session", "admin.layout", undefined, undefined, info);
  const actor: Actor & { userId: string } = { userId: session.userId, anonymousId: null, roles: session.roles };
  if (Date.parse(session.expiresAt) <= d.now().getTime()) return deny("unauthenticated", "session_expired", "admin.layout", undefined, actor, info);
  if (!actor.roles.some((r) => (d.adminRoles ?? ADMIN_APP_ROLES).includes(r))) return deny("forbidden", "not_staff", "admin.layout", undefined, actor, info);
  if (!session.twoFactorVerified) return deny("forbidden", "two_factor_required", "admin.layout", undefined, actor, info);
  return { actor, session };
}

/** For pages and layouts. Sensitive reads must additionally call ctx.sensitiveRead(). */
/** Page-level check: a view of the page does not need a reason; the actions on it do. */
export const guardPage = (permission: AdminPermission, resource?: Resource) => authorize(permission, resource, { view: true });

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; field?: string; details?: Record<string, unknown> } };

/**
 * Wrap a server action. `permission` may be a function of the parsed input when the resource is a target id:
 *   adminAction("users.suspend", { schema, resource: (i) => ({type:"user", id:i.userId}) }, async (ctx, input) => ...)
 * The returned function accepts `unknown` (FormData entries or JSON) so callers can never skip validation.
 */
export function adminAction<S extends z.ZodType, R>(
  permission: AdminPermission,
  opts: { schema: S; resource?: (input: z.infer<S>) => Resource | undefined; reasonField?: string },
  fn: (ctx: AdminContext, input: z.infer<S>) => Promise<R>,
): (raw: unknown) => Promise<ActionResult<R>> {
  return async (raw) => {
    try {
      // Authorize the role first so a forbidden caller learns nothing from validation errors (and is audited).
      const pre = await requireStaff();
      if (!canRole(pre.actor.roles, permission)) await authorize(permission, undefined, { view: true });
      const parsed = opts.schema.safeParse(raw instanceof FormData ? Object.fromEntries(raw.entries()) : raw);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const fieldErrors: Record<string, string> = {};
        for (const i of parsed.error.issues) { const k = i.path.join("."); if (k && !(k in fieldErrors)) fieldErrors[k] = i.message; }
        return { ok: false, error: { code: "validation_failed", message: issue?.message ?? "Invalid input", field: issue?.path.join("."), details: { fieldErrors } } };
      }
      const reason = (parsed.data as Record<string, unknown>)[opts.reasonField ?? "reason"];
      const ctx = await authorize(permission, opts.resource?.(parsed.data), { reason: typeof reason === "string" ? reason : undefined });
      return { ok: true, data: await fn(ctx, parsed.data) };
    } catch (e) {
      const known = e as { name?: string; code?: unknown; message?: string; details?: Record<string, unknown> } | null;
      // Compared by name and code: `instanceof` fails when the class is bundled twice (it turned expected errors into bare 500s).
      if (e instanceof AppError || (known?.name === "AppError" && typeof known.code === "string")) {
        const a = e as AppError;
        return { ok: false, error: { code: a.code, message: a.message, field: (a.details?.field as string | undefined), details: a.details } };
      }
      // Next's own control-flow signals (redirect, notFound) must keep propagating.
      if (typeof (e as { digest?: unknown } | null)?.digest === "string" && /^NEXT_/.test((e as { digest: string }).digest)) throw e;
      return { ok: false, error: unexpected(e, raw) };
    }
  };
}

/**
 * An unexpected failure becomes a readable message with the reason and a reference (logged with the same reference), never a bare 500.
 * Values the person typed are scrubbed from the reason, so a pasted key can never be echoed back or logged.
 */
function unexpected(e: unknown, raw: unknown): { code: string; message: string } {
  const ref = Math.random().toString(36).slice(2, 10);
  const name = e instanceof Error ? e.name : "Error";
  const code = (e as { code?: unknown } | null)?.code;
  let reason = e instanceof Error ? e.message : String(e);
  const typed = raw instanceof FormData ? [...raw.values()] : raw && typeof raw === "object" ? Object.values(raw as Record<string, unknown>) : [];
  for (const v of typed) if (typeof v === "string" && v.length >= 6) reason = reason.split(v).join("[hidden]");
  reason = reason.replace(/\s+/g, " ").slice(0, 240);
  logger.error("admin.action_failed", { ref, name, code: typeof code === "string" ? code : undefined, reason });
  return { code: "internal", message: `That did not work: ${reason} (${name}${typeof code === "string" ? `, ${code}` : ""}). Reference ${ref}: quote it to find the server log entry.` };
}

/** For route handlers (CSV/XLSX/PDF downloads, JSON). Maps AppError to 401/403/400. */
export function adminRoute(permission: AdminPermission, fn: (ctx: AdminContext, req: Request) => Promise<Response>, resource?: (req: Request) => Resource | undefined) {
  return async (req: Request): Promise<Response> => {
    try {
      const ctx = await authorize(permission, resource?.(req));
      return await fn(ctx, req);
    } catch (e) {
      if (e instanceof AppError) {
        const status = e.code === "unauthenticated" ? 401 : e.code === "forbidden" ? 403 : e.code === "validation_failed" ? 400 : 500;
        return Response.json({ error: { code: e.code, message: e.message } }, { status });
      }
      throw e;
    }
  };
}

export { can };

/** Reflect a permission for UI (nav, buttons). Never a substitute for the server check. */
export async function reflect(actor: Actor, permissions: readonly AdminPermission[]): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  for (const p of permissions) out[p] = await can(actor, p, undefined, need().facts).catch(() => false);
  return out;
}
