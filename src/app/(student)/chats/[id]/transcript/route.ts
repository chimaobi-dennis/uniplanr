import { NextResponse } from "next/server";
import { getAccounts } from "@/modules/accounts";
import { getChat } from "@/modules/chat";

export const dynamic = "force-dynamic";

/** Plain-text transcript of one of the signed-in student's own conversations. */
export async function GET(_req: Request, ctx: RouteContext<"/chats/[id]/transcript">) {
  const { id } = await ctx.params;
  let actor;
  try { actor = await getAccounts().requireUser(); } catch { return new NextResponse("Sign in required", { status: 401 }); }
  const chat = getChat();
  if (!(await chat.listConversations(actor)).some((c) => c.id === id)) return new NextResponse("Not found", { status: 404 });
  const lines = (await chat.getTranscript(actor, id)).map((m) => `[${m.at}] ${m.role === "user" ? "You" : "Uniplanr"}: ${m.text}`);
  return new NextResponse(lines.join("\n\n"), { headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="uniplanr-chat-${id.replace(/[^\w-]/g, "")}.txt"`, "Cache-Control": "no-store" } });
}
