import type { Metadata } from "next";
import { ChatSkeleton } from "@/components/skeletons";
import { Suspense } from "react";
import { ChatClient } from "../_components/chat-client";

export const metadata: Metadata = { title: "Start with Uniplanr", description: "Chat with Uniplanr to find the Swedish master's programmes you are eligible for and get a dated plan." };

const SAFE = /^[A-Za-z0-9_-]{1,80}$/;
/** WS-I deep link: /start?step=<stepId>&prompt=<text>. WS-H deep link: /start?programme=<slug>&edition=<editionId>. Values are validated, never trusted as instructions. */
async function Start({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" && SAFE.test(v) ? v : undefined);
  const edition = one(sp.edition), programme = one(sp.programme);
  const step = one(sp.step);
  const extra = typeof sp.prompt === "string" ? sp.prompt.replace(/[\u0000-\u001F\u007F<>]/g, " ").trim().slice(0, 200) : "";
  const prefill = step
    ? `Explain step ${step}${extra ? `: ${extra}` : ""}`
    : edition || programme
    ? `Tell me about ${programme ? `the programme "${programme}"` : "this programme"}${edition ? ` (edition ${edition})` : ""} and whether I am a good fit.`
    : undefined;
  return <ChatClient prefill={prefill} />;
}

export default function StartPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <Suspense fallback={<ChatSkeleton />}><Start {...props} /></Suspense>;
}
