import { Suspense } from "react";
import { ChatSkeleton } from "@/components/skeletons";
import { notFound } from "next/navigation";
import { peekChatActor } from "@/app/api/chat/_actor";
import { getChat } from "@/modules/chat";
import { ChatClient } from "../../_components/chat-client";
import type { UiMessage } from "../../_components/types";

export const metadata = { title: "Your chat | Uniplanr", robots: { index: false } };

async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const chat = getChat();
  const actor = await peekChatActor();
  if (!actor) notFound();
  const lines = await chat.getTranscript(actor, id).catch(() => null);
  if (!lines) notFound();
  const cards = await chat.getToolCards(actor, id);
  // Cards are replayed on the last assistant message so the side panel is rebuilt on resume.
  const messages: UiMessage[] = lines.map((l, i) => ({ id: `h${i}`, role: l.role, text: l.text, cards: [], notices: [] }));
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  if (lastAssistant) lastAssistant.cards = cards;
  return <ChatClient initialId={id} initialMessages={messages} />;
}

export default function ChatPage(props: { params: Promise<{ id: string }> }) {
  return <Suspense fallback={<ChatSkeleton />}><Loaded {...props} /></Suspense>;
}
