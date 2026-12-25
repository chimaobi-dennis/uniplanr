import { apis } from "@/app/(student)/_lib/apis";
import { cache } from "react";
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

type StudentActor = StudentContext["actor"];
const isUnauthenticated = (e: unknown) => (e as { code?: string } | null)?.code === "unauthenticated" || (e instanceof AppError && e.code === "unauthenticated");

export async function requireStudent(next = "/dashboard"): Promise<{ userId: string; actor: StudentActor }> {
  const actor = await currentStudent();
  if (!actor) redirect(`/login?next=${encodeURIComponent(next)}`);
  return { userId: actor.userId, actor };
}

/**
 * The signed-in user, looked up once per render pass (React `cache`): the layout and the page share one session check. Null when
 * signed out, so each caller redirects to its own `next`. In server actions and route handlers `cache` does nothing and every call runs.
 */
const currentStudent = cache(async (): Promise<StudentActor | null> => {
  await connection(); // request-time data: never prerender
  try {
    return await (await apis()).accounts.requireUser();
  } catch (e) {
    if (isUnauthenticated(e)) return null;
    throw e;
  }
});

export async function loadStudent(next = "/dashboard"): Promise<StudentContext> {
  const { actor } = await requireStudent(next);
  return loadStudentContext(actor);
}

/** Everything the student shell and pages share, loaded once per render pass (the actor is the cached object, so it is a stable key). */
const loadStudentContext = cache(async (actor: StudentActor): Promise<StudentContext> => {
  const userId = actor.userId;
  const a = await apis();
  // Independent reads go out together.
  const [profile, entitlements, inbox, advisor, storedGuide, overlay] = await Promise.all([
    a.accounts.getProfile(actor),
    a.billing.getEntitlements(userId),
    a.notifications.unreadCount(userId),
    unreadAdvisorCount(userId),
    a.guides.getGuide(actor),
    programsOverride(userId),
  ]);
  let guide = storedGuide;
  // In fake mode there is no chat to create a plan; seed one from the top matches so the workspace is explorable.
  if (!guide && profile && moduleMode("guides") === "fake") {
    let ids = (await a.matching.matchPrograms(profile, { includeClose: false, limit: 3 })).map((m) => m.programEditionId);
    if (!ids.length) ids = (await a.matching.matchPrograms(profile, { includeClose: true, limit: 3 })).map((m) => m.programEditionId);
    if (!ids.length) ids = (await a.catalog.searchEditions({})).items.slice(0, 3).map((v) => v.edition.id);
    // Key the guide by the signed-in user so getGuide(actor) finds it even if the profile lacks userId.
    if (ids.length) guide = await a.guides.createGuide({ ...profile, userId: profile.userId ?? userId }, ids);
  }
  if (guide) guide = applyOverlay({ ...guide, userId: guide.userId ?? userId }, overlay);
  return { userId, actor, profile, entitlements, guide, timeZone: profile?.personal.timeZone ?? guide?.timeZone ?? "UTC", unread: { inbox, advisor } };
});

/** Editions for the programmes in a guide, in rank order. */
export async function loadEditions(guide: Guide): Promise<Map<string, ProgramEditionView>> {
  const cat = (await apis()).catalog;
  const out = new Map<string, ProgramEditionView>();
  await Promise.all(guide.programs.map(async (p) => { const v = await cat.getEdition(p.programEditionId); if (v) out.set(p.programEditionId, v); }));
  return out;
}
