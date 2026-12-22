import type { ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

/** Slot for rich tool results (programme list, deadlines…). Feature code supplies `children`. */
export function ToolCard({ title, status = "done", children }: { title: string; status?: "running" | "done" | "error"; children?: ReactNode }) {
  return (
    <section aria-label={title} className="overflow-hidden rounded-2xl border border-ink/10 bg-white text-sm">
      <header className="flex items-center gap-2 border-b border-ink/10 px-4 py-2 font-medium">
        {status === "running" && <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" />}
        <span>{title}</span>
        {status === "running" && <span className="sr-only">in progress</span>}
        {status === "error" && <span className="ml-auto text-xs text-danger">Couldn’t finish</span>}
      </header>
      {children && <div className="p-4">{children}</div>}
    </section>
  );
}
