import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/contracts";
import { getAccounts } from "@/modules/accounts";
import { logPortalClick } from "@/app/(student)/_lib/store";
import { buildClickEntry, isPortalUrl } from "../../../_lib/handoff";
import { resolveHandoff } from "../../../_lib/resolve";

export const dynamic = "force-dynamic";

/** Logs the click (ids only), then redirects to the generated portal URL. Falls back to portal search by code. */
export async function GET(request: NextRequest, ctx: RouteContext<"/go/portal/[editionId]/out">) {
  const { editionId } = await ctx.params;
  const base = request.nextUrl;
  let userId: string;
  try { userId = (await getAccounts().requireUser()).userId; } catch (e) {
    if (e instanceof AppError && e.code === "unauthenticated") return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(`/go/portal/${editionId}`)}`, base));
    throw e;
  }
  const { urls, decision } = await resolveHandoff(editionId);
  const back = new URL(`/go/portal/${encodeURIComponent(editionId)}`, base);
  if (!decision.ok || !urls) return NextResponse.redirect(back);
  const target = decision.mode === "basket" ? urls.addToBasket : urls.findOnPortal;
  if (!isPortalUrl(target)) return NextResponse.redirect(back);
  logPortalClick(userId, buildClickEntry(userId, editionId, decision.mode, new Date().toISOString(), base.searchParams.get("from") ?? undefined));
  const res = NextResponse.redirect(target, 302);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
