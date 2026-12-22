import { e2eOutbox } from "@/modules/accounts";

/** Test-only: lists/clears mails the auth flows "sent" (verification, reset, magic-link, invite links). 404 outside E2E. */
export async function GET() {
  const box = e2eOutbox();
  return box ? Response.json({ messages: box.list() }, { headers: { "Cache-Control": "no-store" } }) : new Response(null, { status: 404 });
}
export async function DELETE() {
  const box = e2eOutbox();
  if (!box) return new Response(null, { status: 404 });
  box.clear();
  return new Response(null, { status: 204 });
}
