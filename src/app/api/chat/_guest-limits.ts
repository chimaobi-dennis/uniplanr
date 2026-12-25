import { enforce } from "@/lib/rate-limit";

const SIGN_UP = "You have reached the limit for chatting without an account. Create a free account to keep going.";
const BUSY = "Guest chat is very busy right now. Create a free account to keep going, or try again later.";

/** First address in x-forwarded-for (set by the hosting platform). Unknown callers share one bucket. */
export const clientIp = (h: { get(name: string): string | null }): string => h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

/**
 * Cost ceiling for chat without an account. Call BEFORE a guest session is created: a caller who sends no cookie gets a new
 * session id on every request, so only the network address (and a global count) can bound them.
 * Signed-in users are not limited here; their plan budget applies.
 */
export async function enforceGuestChatLimits(actor: { userId?: string | null; anonymousId?: string | null } | null, ip: string): Promise<void> {
  if (actor?.userId) return;
  await enforce("chatGuestIp", ip, SIGN_UP);
  if (actor?.anonymousId) await enforce("chatGuestDay", actor.anonymousId, SIGN_UP);
  await enforce("chatGuestGlobal", "all", BUSY);
}
