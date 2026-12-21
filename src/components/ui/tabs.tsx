"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";

export type TabItem = { id: string; label: string; content: ReactNode; disabled?: boolean };

export function Tabs({ items, defaultId, label, className }: { items: TabItem[]; defaultId?: string; label: string; className?: string }) {
  const base = useId();
  const enabled = items.filter((i) => !i.disabled);
  const [active, setActive] = useState(defaultId ?? enabled[0]?.id);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKey(e: KeyboardEvent) {
    const i = enabled.findIndex((t) => t.id === active);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % enabled.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + enabled.length) % enabled.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = enabled.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const id = enabled[next].id;
    setActive(id);
    refs.current[id]?.focus();
  }

  return (
    <div className={className}>
      <div role="tablist" aria-label={label} onKeyDown={onKey} className="flex gap-1 overflow-x-auto border-b border-ink/10">
        {items.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            id={`${base}-t-${t.id}`}
            role="tab"
            type="button"
            disabled={t.disabled}
            aria-selected={active === t.id}
            aria-controls={`${base}-p-${t.id}`}
            tabIndex={active === t.id ? 0 : -1}
            onClick={() => setActive(t.id)}
            className={cn("-mb-px shrink-0 border-b-2 px-4 py-2.5 text-sm font-semibold disabled:opacity-40", active === t.id ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink")}
          >
            {t.label}
          </button>
        ))}
      </div>
      {items.map((t) => (
        <div key={t.id} id={`${base}-p-${t.id}`} role="tabpanel" aria-labelledby={`${base}-t-${t.id}`} hidden={active !== t.id} tabIndex={0} className="pt-4">
          {active === t.id && t.content}
        </div>
      ))}
    </div>
  );
}
