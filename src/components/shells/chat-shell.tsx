"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { PanelRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheet } from "@/components/ui/dialog";

/**
 * Messages + composer, with a side panel. Desktop (lg): panel beside the thread.
 * Mobile: panel opens as a bottom sheet from a button in the header.
 */
export function ChatShell({ title = "Chat with Uniplanr", messages, composer, suggestions, panel, panelTitle = "Your plan", header }: {
  title?: string;
  messages: ReactNode;
  composer: ReactNode;
  suggestions?: ReactNode;
  panel?: ReactNode;
  panelTitle?: string;
  header?: ReactNode;
}) {
  const [sheet, setSheet] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  });

  return (
    <div className="mx-auto flex h-[calc(100dvh-0px)] max-w-6xl lg:gap-4 lg:px-4">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-ink/10 px-4 py-3">
          <h1 className="font-display text-lg font-semibold">{title}</h1>
          <div className="flex items-center gap-2">
            {header}
            {panel && (
              <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setSheet(true)} aria-haspopup="dialog">
                <PanelRight size={16} aria-hidden /> {panelTitle}
              </Button>
            )}
          </div>
        </div>
        <div role="log" aria-live="polite" aria-label="Conversation" className="flex-1 space-y-4 overflow-y-auto px-4 py-5">
          {messages}
          <div ref={end} />
        </div>
        <div className="space-y-3 border-t border-ink/10 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {suggestions}
          {composer}
        </div>
      </div>
      {panel && <aside aria-label={panelTitle} className="hidden w-80 shrink-0 border-l border-ink/10 lg:block">{panel}</aside>}
      {panel && (
        <BottomSheet open={sheet} onClose={() => setSheet(false)} title={panelTitle}>
          {panel}
        </BottomSheet>
      )}
    </div>
  );
}
