import { connection } from "next/server";
import { CompositionError } from "@/server/config";
import { getContainer } from "@/server/container";
import { buildHealth } from "@/server/health";

const headers = { "Cache-Control": "no-store" };

// GET /api/health: module modes, DB reachability, wiring counts. No secrets. 503 when the app must not receive traffic.
export async function GET() {
  await connection(); // opt out of prerendering (cacheComponents): health must be live
  try {
    const report = await buildHealth(await getContainer());
    return Response.json(report, { status: report.status === "down" ? 503 : 200, headers });
  } catch (e) {
    if (e instanceof CompositionError) return Response.json({ status: "down", productionBlockers: e.problems }, { status: 503, headers });
    return Response.json({ status: "down", productionBlockers: ["container failed to start"] }, { status: 503, headers });
  }
}
