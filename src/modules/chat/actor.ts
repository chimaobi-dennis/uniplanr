import type { Actor } from "@/contracts";
import { getAccounts } from "../accounts";

/** The caller as chat sees them: signed-in user or guest (guest session started on demand). Always from the session. */
export async function currentActor(): Promise<Actor> {
  const a = getAccounts() as unknown as { requireActor?: () => Promise<Actor>; getSession(): Promise<{ userId: string | null; anonymousId: string | null; roles: Actor["roles"] } | null>; startAnonymousSession(): Promise<{ userId: string | null; anonymousId: string | null; roles: Actor["roles"] }> };
  if (typeof a.requireActor === "function") return a.requireActor();
  const s = (await a.getSession()) ?? (await a.startAnonymousSession());
  return { userId: s.userId, anonymousId: s.anonymousId, roles: s.roles };
}
