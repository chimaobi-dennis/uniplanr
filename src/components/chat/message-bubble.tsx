import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

export type MessageRole = "user" | "assistant";

export function MessageBubble({ role, children, sources, tools, pending }: { role: MessageRole; children: ReactNode; sources?: { label: string; href: string }[]; tools?: ReactNode; pending?: boolean }) {
  const mine = role === "user";
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div className={cn("max-w-[85%] space-y-2 sm:max-w-[75%]", mine && "items-end")}>
        <div className={cn("whitespace-pre-wrap rounded-3xl px-4 py-3 text-sm leading-relaxed", mine ? "rounded-br-lg bg-ink text-white" : "rounded-bl-lg bg-lilac text-ink")}>
          <span className="sr-only">{mine ? "You said: " : "Uniplanr said: "}</span>
          {children}
        </div>
        {tools}
        {!mine && sources && sources.length > 0 && !pending && (
          <ul aria-label="Sources" className="flex flex-wrap gap-1.5 text-xs">
            {sources.map((s, i) => (
              <li key={s.href}>
                <a href={s.href} target="_blank" rel="noopener noreferrer" className="rounded-full border border-ink/15 px-2.5 py-1 hover:bg-ink/5">[{i + 1}] {s.label}</a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
