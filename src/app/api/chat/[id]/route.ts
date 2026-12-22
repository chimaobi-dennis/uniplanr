import { AppError } from "@/contracts";
import { isAppError, requireChatActor } from "@/app/api/chat/_actor";
import { getChat } from "@/modules/chat";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const actor = await requireChatActor();
    const chat = getChat();
    return Response.json({ id, messages: await chat.getTranscript(actor, id), cards: await chat.getToolCards(actor, id) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    const b = isAppError(e) ? e : new AppError("internal", "Something went wrong.");
    return Response.json(b.toBody(), { status: b.code === "not_found" ? 404 : b.code === "unauthenticated" ? 401 : 500 });
  }
}
