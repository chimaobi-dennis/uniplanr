import { AppError } from "@/contracts";
import { currentActor, getChat } from "@/modules/chat";

/** Transcript download (S8). Owner only. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const md = await getChat().exportTranscript(await currentActor(), id);
    return new Response(md, { headers: { "content-type": "text/markdown; charset=utf-8", "content-disposition": `attachment; filename="uniplanr-chat-${id.replace(/[^\w-]/g, "")}.md"`, "cache-control": "no-store" } });
  } catch (e) {
    const b = e instanceof AppError ? e : new AppError("internal", "Something went wrong.");
    return Response.json(b.toBody(), { status: b.code === "not_found" ? 404 : 500 });
  }
}
