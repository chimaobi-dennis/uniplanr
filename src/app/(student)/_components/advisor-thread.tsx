"use client";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { markAdvisorReadAction, sendAdvisorMessageAction } from "../_actions";

export interface Msg { id: string; at: string; from: "student" | "advisor"; body: string }

export function AdvisorThread({ messages, hadUnread }: { messages: Msg[]; hadUnread: boolean }) {
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [text, setText] = useState("");
  const [list, add] = useOptimistic(messages, (cur: Msg[], m: Msg) => [...cur, m]);
  const bottom = useRef<HTMLLIElement>(null);
  useEffect(() => { if (hadUnread) void markAdvisorReadAction(); }, [hadUnread]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [list.length]);
  function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText("");
    start(async () => {
      add({ id: `tmp_${Date.now()}`, at: new Date().toISOString(), from: "student", body });
      const r = await sendAdvisorMessageAction(body);
      if (!r.ok) { toast({ tone: "error", title: r.error }); setText(body); }
    });
  }
  return (
    <div className="flex flex-col gap-4">
      <ul aria-label="Messages" aria-live="polite" className="max-h-[55vh] min-h-40 space-y-2 overflow-y-auto rounded-3xl border border-ink/10 p-4">
        {list.length === 0 && <li className="text-sm text-muted">No messages yet. Say hello to your advisor.</li>}
        {list.map((m) => (
          <li key={m.id} className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm ${m.from === "student" ? "ml-auto bg-ink text-white" : "bg-lilac"}`}>
            <p>{m.body}</p><time dateTime={m.at} className={`block text-[10px] ${m.from === "student" ? "text-white/70" : "text-muted"}`}>{new Date(m.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</time>
          </li>
        ))}
        <li ref={bottom} aria-hidden />
      </ul>
      <form onSubmit={send} className="space-y-2">
        <Textarea label="Message your advisor" hideLabel rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message" />
        <Button type="submit" variant="dark" loading={pending} disabled={!text.trim()}>Send</Button>
      </form>
    </div>
  );
}
