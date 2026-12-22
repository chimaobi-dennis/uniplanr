"use client";

import { InlineLoading } from "@/components/ui/skeleton";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ChatEvent } from "@/modules/chat";
import { ToolResultCard, UpgradeCard } from "./cards";
import { SidePanelContent } from "./side-panel";
import type { Card, UiMessage } from "./types";

const STARTERS = ["I have a bachelor's degree and want a master's in Sweden", "What are the deadlines for autumn 2027?", "Which scholarships could I get?"];
let uid = 0;
const nid = () => `m${Date.now().toString(36)}${uid++}`;

export function ChatClient({ initialId, initialMessages = [], prefill }: { initialId?: string; initialMessages?: UiMessage[]; prefill?: string }) {
  const [id, setId] = useState(initialId);
  const [messages, setMessages] = useState<UiMessage[]>(initialMessages);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [draft, setDraft] = useState(prefill ?? "");
  const endRef = useRef<HTMLDivElement>(null);
  const lastText = useRef("");
  const cards: Card[] = messages.flatMap((m) => m.cards);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "end" }); }, [messages]);

  const send = useCallback(async (raw: string, retry = false) => {
    const text = raw.trim().slice(0, 1000);
    if (!text || busy) return;
    lastText.current = text;
    const aId = nid();
    setBusy(true);
    setMessages((m) => [...(retry ? m.filter((x) => !x.error) : m), ...(retry ? [] : [{ id: nid(), role: "user" as const, text, cards: [], notices: [] }]), { id: aId, role: "assistant", text: "", cards: [], notices: [] }]);
    const patch = (fn: (m: UiMessage) => UiMessage) => setMessages((all) => all.map((x) => (x.id === aId ? fn(x) : x)));
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: id, text }) });
      if (!res.ok || !res.body) { const b = await res.json().catch(() => ({ message: "Something went wrong." })); patch((m) => ({ ...m, error: { message: b.message ?? "Something went wrong.", retryable: res.status >= 500 || res.status === 429 } })); return; }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!line) continue;
          const ev = JSON.parse(line) as ChatEvent;
          if (ev.type === "conversation") { setId(ev.conversationId); if (!id) window.history.replaceState(null, "", `/chat/${ev.conversationId}`); }
          else if (ev.type === "text") patch((m) => ({ ...m, text: m.text + ev.delta }));
          else if (ev.type === "tool_result") patch((m) => ({ ...m, cards: [...m.cards, { tool: ev.tool, result: ev.result }] }));
          else if (ev.type === "notice") patch((m) => ({ ...m, notices: [...m.notices, { kind: ev.kind, message: ev.message }] }));
          else if (ev.type === "error") patch((m) => ({ ...m, error: { message: ev.message, retryable: ev.retryable } }));
        }
      }
    } catch {
      patch((m) => ({ ...m, error: { message: "Connection lost. Your message is saved.", retryable: true } }));
    } finally { setBusy(false); }
  }, [busy, id]);

  const panel = <SidePanelContent cards={cards} />;
  return (
    <div className="mx-auto flex h-[calc(100dvh-4rem)] max-w-6xl lg:gap-4 lg:px-4">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-ink/10 px-4 py-3">
          <h1 className="font-display text-lg font-semibold">Chat with Uniplanr</h1>
          <div className="flex items-center gap-3 text-sm">
            {id && <a className="underline" href={`/api/chat/${id}/transcript`} download>Download transcript</a>}
            <Link className="underline" href="/chat">History</Link>
            <button type="button" className="rounded-full border border-ink/20 px-3 py-1 lg:hidden" onClick={() => setSheet(true)} aria-haspopup="dialog">Your plan</button>
          </div>
        </div>
        <div role="log" aria-live="polite" aria-label="Conversation" className="flex-1 space-y-4 overflow-y-auto px-4 py-5">
          {messages.length === 0 && <p className="text-muted">Hi! I&apos;m Uniplanr. I guide you to the Swedish master&apos;s programmes you are eligible for and build your dated plan. You apply directly on the university portal; I show you exactly how. What did you study?</p>}
          {messages.map((m) => (
            <div key={m.id} className={m.role === "user" ? "flex justify-end" : "space-y-3"}>
              {m.role === "user" ? <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-ink px-4 py-2 text-white">{m.text}</p> : (
                <>
                  {m.text && <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-lilac px-4 py-2">{m.text}</p>}
                  {!m.text && busy && !m.error && m.cards.length === 0 && <p className="text-muted" aria-label="Uniplanr is typing">…</p>}
                  {m.cards.map((c, i) => <ToolResultCard key={i} card={c} />)}
                  {m.notices.map((n, i) => n.kind === "upgrade" ? <UpgradeCard key={i} hint={{ message: n.message, requiredPlan: "pro" }} /> : <p key={i} className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-lilac px-4 py-2">{n.message}</p>)}
                  {m.error && <p role="alert" className="text-red-800">{m.error.message} {m.error.retryable && <button type="button" className="underline" onClick={() => send(lastText.current, true)}>Try again</button>}</p>}
                </>
              )}
            </div>
          ))}
          <div ref={endRef} />
        </div>
        <div className="space-y-3 border-t border-ink/10 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {messages.length === 0 && <div className="flex flex-wrap gap-2">{STARTERS.map((s) => <button key={s} type="button" className="rounded-full border border-ink/20 px-3 py-1 text-sm" onClick={() => send(s)}>{s}</button>)}</div>}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const t = draft; setDraft(""); void send(t); }}>
            <label className="sr-only" htmlFor="chat-input">Message Uniplanr</label>
            <textarea id="chat-input" rows={1} maxLength={1000} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask Uniplanr anything…" className="min-h-11 flex-1 resize-none rounded-2xl border border-ink/20 px-4 py-2"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); const t = draft; setDraft(""); void send(t); } }} />
            <button type="submit" data-pending-managed disabled={busy || !draft.trim()} aria-busy={busy || undefined} className="rounded-full bg-brand px-5 font-medium text-ink disabled:opacity-50">{busy && <InlineLoading className="mr-2" />}Send</button>
          </form>
          <p className="text-xs text-muted">Uniplanr guides you; you apply on the official portal. Check official pages for final details.</p>
        </div>
      </div>
      <aside aria-label="Your plan" className="hidden w-80 shrink-0 overflow-y-auto border-l border-ink/10 lg:block">{panel}</aside>
      {sheet && (
        <div role="dialog" aria-modal="true" aria-label="Your plan" className="fixed inset-0 z-50 flex items-end bg-ink/40 lg:hidden" onClick={() => setSheet(false)}>
          <div className="max-h-[80dvh] w-full overflow-y-auto rounded-t-3xl bg-white" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="m-3 ml-auto block rounded-full border border-ink/20 px-3 py-1 text-sm" onClick={() => setSheet(false)}>Close</button>
            {panel}
          </div>
        </div>
      )}
    </div>
  );
}
