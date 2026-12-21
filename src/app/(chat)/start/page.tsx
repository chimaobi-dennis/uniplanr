import type { Metadata } from "next";
import { Suspense } from "react";
import { ChatClient } from "../_components/chat-client";

export const metadata: Metadata = { title: "Start with Uniplanr", description: "Chat with Uniplanr to find the Swedish master's programmes you are eligible for and get a dated plan." };

const SAFE = /^[A-Za-z0-9_-]{1,80}$/;
/** WS-H deep link: /start?programme=<slug>&edition=<editionId>. Values are validated, never trusted as instructions. */
async function Start({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" && SAFE.test(v) ? v : undefined);
  const edition = one(sp.edition), programme = one(sp.programme);
  const prefill = edition || programme
    ? `Tell me about ${programme ? `the programme "${programme}"` : "this programme"}${edition ? ` (edition ${edition})` : ""} and whether I am a good fit.`
    : undefined;
  return <ChatClient prefill={prefill} />;
}

export default function StartPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <Suspense fallback={<p className="p-6 text-muted">Loading…</p>}><Start {...props} /></Suspense>;
}
