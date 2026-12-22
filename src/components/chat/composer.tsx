"use client";

import { useState, type KeyboardEvent } from "react";
import { SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Enter sends, Shift+Enter adds a line. Disabled while a reply streams. */
export function Composer({ onSend, disabled, placeholder = "Ask Uniplanr anything…" }: { onSend: (text: string) => void; disabled?: boolean; placeholder?: string }) {
  const [text, setText] = useState("");
  const send = () => {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t);
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };
  return (
    <form onSubmit={(e) => (e.preventDefault(), send())} className="flex items-end gap-2">
      <label htmlFor="composer" className="sr-only">Message</label>
      <textarea id="composer" rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} placeholder={placeholder} className="max-h-40 min-h-11 flex-1 resize-none rounded-2xl border border-ink/20 bg-white px-4 py-2.5 text-sm" />
      <Button type="submit" disabled={disabled || !text.trim()} aria-label="Send message" className="!px-4"><SendHorizontal size={18} aria-hidden /></Button>
    </form>
  );
}
