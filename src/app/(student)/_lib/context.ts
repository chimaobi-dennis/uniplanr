import { apis } from "@/app/(student)/_lib/apis";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AppError, type Entitlements, type Guide, type StudentProfile, type Actor, type ProgramEditionView } from "@/contracts";
import { moduleMode } from "@/modules/_shared/select";
import { programsOverride, unreadAdvisorCount } from "./store";

export interface StudentContext {
  userId: string;
  actor: Actor & { userId: string };
  profile: StudentProfile | null;
  entitlements: Entitlements;
  guide: Guide | null;
  timeZone: string;
  unread: { inbox: number; advisor: number };
}

/** Overlay decisions/ranking kept in the student store until guides exposes them (Asks). */
export function applyOverlay(guide: Guide, programs: Guide["programs"] | null): Guide {
  if (!programs) return guide;
  const ids = new Set(guide.programs.map((p) => p.programEditionId));
  return { ...guide, programs: programs.filter((p) => ids.has(p.programEditionId)) };
}

export async function requireStudent(next = "/dashboard"): Promise<{ userId: string; actor: StudentContext["actor"] }> {
  await connection(); // request-time data: never prerender
  try {
    const actor = await (await apis()).accounts.requireUser();
    return { userId: actor.userId, actor };
  } catch (e) {
    if ((e as { code?: string } | null)?.code === "unauthenticated" || (e instanceof AppError && e.code === "unauthenticated")) redirect(`/login?next=${encodeURIComponent(next)}`);
    throw e;
  }
}

export async function loadStudent(next = "/dashboard"): Promise<StudentContext> {
  const { userId, actor } = await requireStudent(next);
  const [profile, entitlements, inbox] = await Promise.all([
    (await apis()).accounts.getProfile(actor),
    (await apis()).billing.getEntitlements(userId),
    (await apis()).notifications.unreadCount(userId),
  ]);
  let guide = await (await apis()).guides.getGuide(actor);
  // In fake mode there is no chat to create a plan; seed one from the top matches so the workspace is explorable.
  if (!guide && profile && moduleMode("guides") === "fake") {
    const a = await apis();
    let ids = (await a.matching.matchPrograms(profile, { includeClose: false, limit: 3 })).map((m) => m.programEditionId);
    if (!ids.length) ids = (await a.matching.matchPrograms(profile, { includeClose: true, limit: 3 })).map((m) => m.programEditionId);
    if (!ids.length) ids = (await a.catalog.searchEditions({})).items.slice(0, 3).map((v) => v.edition.id);
    // Key the guide by the signed-in user so getGuide(actor) finds it even if the profile lacks userId.
    if (ids.length) guide = await a.guides.createGuide({ ...profile, userId: profile.userId ?? userId }, ids);
  }
  if (guide) guide = applyOverlay({ ...guide, userId: guide.userId ?? userId }, await programsOverride(userId));
  return { userId, actor, profile, entitlements, guide, timeZone: profile?.personal.timeZone ?? guide?.timeZone ?? "UTC", unread: { inbox, advisor: await unreadAdvisorCount(userId) } };
}

/** Editions for the programmes in a guide, in rank order. */
export async function loadEditions(guide: Guide): Promise<Map<string, ProgramEditionView>> {
  const cat = (await apis()).catalog;
  const out = new Map<string, ProgramEditionView>();
  await Promise.all(guide.programs.map(async (p) => { const v = await cat.getEdition(p.programEditionId); if (v) out.set(p.programEditionId, v); }));
  return out;
}
