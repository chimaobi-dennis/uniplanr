"use client";
import { useState } from "react";

/** The paste area with a live size readout, so a large paste is seen to have landed before it is submitted. */
export function PasteBox({ name = "content", rows = 12, className, required }: { name?: string; rows?: number; className?: string; required?: boolean }) {
  const [text, setText] = useState("");
  const cards = (text.match(/searchresultcard/g) ?? []).length;
  const lines = text.trim() ? text.trim().split(/\r?\n/).length : 0;
  const kb = Math.round(text.length / 1024);
  const guess = cards > 0 ? `${cards} programme card${cards === 1 ? "" : "s"} found` : text.trim().startsWith("[") || text.trim().startsWith("{") ? "JSON" : `${Math.max(lines - 1, 0)} data row${lines - 1 === 1 ? "" : "s"} (if CSV)`;
  return (
    <div>
      <textarea name={name} rows={rows} required={required} value={text} onChange={(e) => setText(e.target.value)} className={className} />
      <p className="mt-1 text-xs text-neutral-600" aria-live="polite">{text ? `${kb < 1 ? "<1" : kb} KB pasted, ${guess}.` : "Nothing pasted yet."}</p>
    </div>
  );
}
