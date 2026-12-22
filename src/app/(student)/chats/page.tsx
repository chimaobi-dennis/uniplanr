import { apis } from "@/app/(student)/_lib/apis";
import Link from "next/link";
import { loadStudent } from "../_lib/context";

export const metadata = { title: "Chat history · Uniplanr" };

export default async function ChatsPage() {
  const { actor } = await loadStudent("/chats");
  const list = await (await apis()).chat.listConversations(actor);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-semibold">Chat history</h1>
      {list.length === 0 ? <p className="text-sm text-muted">No chats yet. <Link className="font-semibold underline" href="/start">Start one</Link>.</p> : (
        <ul className="space-y-2">{list.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 rounded-2xl border border-ink/10 p-4">
            <div><Link className="font-semibold underline" href={`/chat/${c.id}`}>{c.title}</Link><p className="text-xs text-muted">{c.updatedAt.slice(0, 10)}</p></div>
            <a className="text-sm font-semibold underline" href={`/chats/${c.id}/transcript`} download>Download transcript</a>
          </li>
        ))}</ul>
      )}
    </div>
  );
}
