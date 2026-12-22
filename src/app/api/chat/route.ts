import { z } from "zod";
import { AppError } from "@/contracts";
import { isAppError, requireChatActor } from "@/app/api/chat/_actor";
import { createRateLimiter, getChat } from "@/modules/chat";

const Body = z.object({ conversationId: z.string().min(1).max(100).optional(), text: z.string().min(1).max(4000) });
const allow = createRateLimiter(20, 60_000);

const errJson = (e: unknown) => {
  const body = isAppError(e) ? e.toBody() : new AppError("internal", "Something went wrong.", { retryable: true }).toBody();
  const status = { validation_failed: 400, unauthenticated: 401, forbidden: 403, not_found: 404, rate_limited: 429 }[body.code as string] ?? 500;
  return Response.json(body, { status });
};

/** POST: one streamed turn as NDJSON (one ChatEvent per line). */
export async function POST(req: Request) {
  try {
    const actor = await requireChatActor();
    const key = actor.userId ?? actor.anonymousId ?? "anon";
    if (!allow(key)) throw new AppError("rate_limited", "You're sending messages quickly. Please wait a moment.", { retryable: true });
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
  try { return Response.json({ conversations: await getChat().listConversations(await requireChatActor()) }, { headers: { "cache-control": "no-store" } }); }
  catch (e) { return errJson(e); }
}
