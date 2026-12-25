import { z } from "zod";
import { AppError } from "@/contracts";
import { isAppError, peekChatActor, requireChatActor } from "@/app/api/chat/_actor";
import { clientIp, enforceGuestChatLimits } from "@/app/api/chat/_guest-limits";
import { getChat } from "@/modules/chat";
import { enforce, retryAfterOf } from "@/lib/rate-limit";

const Body = z.object({ conversationId: z.string().min(1).max(100).optional(), text: z.string().min(1).max(4000) });

const errJson = (e: unknown) => {
  const body = isAppError(e) ? e.toBody() : new AppError("internal", "Something went wrong.", { retryable: true }).toBody();
  const status = { validation_failed: 400, unauthenticated: 401, forbidden: 403, not_found: 404, rate_limited: 429 }[body.code as string] ?? 500;
  const retry = retryAfterOf(e);
  return Response.json(body, { status, headers: retry ? { "Retry-After": String(retry) } : undefined });
};

/** POST: one streamed turn as NDJSON (one ChatEvent per line). */
export async function POST(req: Request) {
  try {
    // Guests are bounded before any session row or model call is made (a cookie-less caller would otherwise get a fresh limit each time).
    await enforceGuestChatLimits(await peekChatActor(), clientIp(req.headers));
    const actor = await requireChatActor();
    const key = actor.userId ?? actor.anonymousId ?? "anon";
    await enforce("chat", key, "You're sending messages quickly. Please wait a moment.");
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new AppError("validation_failed", "Message is empty or too long.");
    const events = getChat().handleMessage(actor, parsed.data);
    const enc = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const ev of events) controller.enqueue(enc.encode(JSON.stringify(ev) + "\n"));
        } catch (e) {
          const b = isAppError(e) ? e.toBody() : { code: "internal", message: "Something interrupted that answer.", retryable: true };
          controller.enqueue(enc.encode(JSON.stringify({ type: "error", code: b.code, retryable: b.retryable, message: b.message }) + "\n"));
        }
        controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
  } catch (e) { return errJson(e); }
}

/** GET: the caller's conversation history. */
export async function GET() {
  try {
    // Reading history never creates a guest session: a caller with no session simply has no conversations.
    const actor = await peekChatActor();
    return Response.json({ conversations: actor ? await getChat().listConversations(actor) : [] }, { headers: { "cache-control": "no-store" } });
  }
  catch (e) { return errJson(e); }
}
