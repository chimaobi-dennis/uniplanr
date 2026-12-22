import { Suspense } from "react";
import { ChatSkeleton } from "@/components/skeletons";
import { peekChatActor } from "@/app/api/chat/_actor";
import { getChat } from "@/modules/chat";

export const metadata = { title: "Chat history | Uniplanr", robots: { index: false } };

async function History() {
  const actor = await peekChatActor();
  const list = actor ? await getChat().listConversations(actor) : [];
  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="font-display text-2xl font-semibold">Your conversations</h1>
      <p className="mt-1 text-muted">Pick up where you left off, or download a transcript.</p>
      <ul className="mt-6 divide-y divide-ink/10 rounded-2xl border border-ink/10">
        {list.length === 0 && <li className="p-4 text-muted">No conversations yet. <a className="underline" href="/start">Start one</a>.</li>}
        {list.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 p-4">
            <a className="font-medium underline" href={`/chat/${c.id}`}>{c.title}</a>
            <span className="flex items-center gap-3 text-sm text-muted"><time dateTime={c.updatedAt}>{new Date(c.updatedAt).toLocaleDateString("en-GB")}</time><a className="underline" href={`/api/chat/${c.id}/transcript`} download>Download</a></span>
          </li>
        ))}
      </ul>
      <a className="mt-6 inline-block rounded-full bg-brand px-5 py-2 font-medium" href="/start">New chat</a>
    </div>
  );
}

export default function HistoryPage() {
  return <Suspense fallback={<ChatSkeleton />}><History /></Suspense>;
}
