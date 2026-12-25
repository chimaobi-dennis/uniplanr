import { connection } from "next/server";
import { canRole } from "@/modules/admin";
import { CompositionError } from "@/server/config";
import { getContainer, type Container } from "@/server/container";
import { buildHealth, publicHealth, type HealthReport } from "@/server/health";

const headers = { "Cache-Control": "no-store" };

/**
 * The full report (module modes, wiring, missing-variable names) is for staff who may read system status: a signed-in session with
 * `system.read` and a completed second factor. Read straight from the session, without the admin guard, so an anonymous probe
 * every few seconds does not write an audit "denied" row each time. Any failure here means "not staff".
 */
async function mayReadDetail(c: Container): Promise<boolean> {
  try {
    const s = await c.apis.accounts.getSession();
    return !!s?.userId && s.twoFactorVerified === true && Date.parse(s.expiresAt) > c.deps.now().getTime() && canRole(s.roles, "system.read");
  } catch { return false; }
}

// GET /api/health: public callers (load balancer, uptime monitor) get `{ status }` only; 503 when the app must not receive traffic.
export async function GET() {
  await connection(); // opt out of prerendering (cacheComponents): health must be live
  let report: HealthReport | { status: "down"; productionBlockers: string[] };
  let detail = false;
  try {
    const c = await getContainer();
    [report, detail] = await Promise.all([buildHealth(c), mayReadDetail(c)]);
  } catch (e) {
    // The container did not start, so nobody can be identified: the reason is in the server log, never in the public response.
    console.error("[health] container failed to start", e instanceof CompositionError ? e.problems : e instanceof Error ? e.name : "error");
    report = { status: "down", productionBlockers: e instanceof CompositionError ? e.problems : ["container failed to start"] };
  }
  return Response.json(detail ? report : publicHealth(report), { status: report.status === "down" ? 503 : 200, headers });
}
