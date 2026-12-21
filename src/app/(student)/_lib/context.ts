import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AppError, type Entitlements, type Guide, type StudentProfile, type Actor, type ProgramEditionView } from "@/contracts";
import { getAccounts } from "@/modules/accounts";
import { getBilling } from "@/modules/billing";
import { getCatalog } from "@/modules/catalog";
import { getGuides } from "@/modules/guides";
import { getMatching } from "@/modules/matching";
import { getNotifications } from "@/modules/notifications";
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
export function applyOverlay(guide: Guide, programs = programsOverride(guide.userId ?? "")): Guide {
  if (!programs) return guide;
  const ids = new Set(guide.programs.map((p) => p.programEditionId));
  return { ...guide, programs: programs.filter((p) => ids.has(p.programEditionId)) };
}

export async function requireStudent(next = "/dashboard"): Promise<{ userId: string; actor: StudentContext["actor"] }> {
  await connection(); // request-time data: never prerender
  try {
    const actor = await getAccounts().requireUser();
    return { userId: actor.userId, actor };
  } catch (e) {
    if (e instanceof AppError && e.code === "unauthenticated") redirect(`/login?next=${encodeURIComponent(next)}`);
    throw e;
  }
}

export async function loadStudent(next = "/dashboard"): Promise<StudentContext> {
  const { userId, actor } = await requireStudent(next);
  const [profile, entitlements, inbox] = await Promise.all([
    getAccounts().getProfile(actor),
    getBilling().getEntitlements(userId),
    getNotifications().unreadCount(userId),
  ]);
  let guide = await getGuides().getGuide(actor);
  // In fake mode there is no chat to create a plan; seed one from the top matches so the workspace is explorable.
  if (!guide && profile && moduleMode("guides") === "fake") {
    const matches = await getMatching().matchPrograms(profile, { includeClose: false, limit: 3 });
    const ids = matches.map((m) => m.programEditionId);
    if (ids.length) guide = await getGuides().createGuide(profile, ids);
  }
  if (guide) guide = applyOverlay({ ...guide, userId: guide.userId ?? userId }, programsOverride(userId));
  return { userId, actor, profile, entitlements, guide, timeZone: profile?.personal.timeZone ?? guide?.timeZone ?? "UTC", unread: { inbox, advisor: unreadAdvisorCount(userId) } };
}

/** Editions for the programmes in a guide, in rank order. */
export async function loadEditions(guide: Guide): Promise<Map<string, ProgramEditionView>> {
  const cat = getCatalog();
  const out = new Map<string, ProgramEditionView>();
  await Promise.all(guide.programs.map(async (p) => { const v = await cat.getEdition(p.programEditionId); if (v) out.set(p.programEditionId, v); }));
  return out;
}
