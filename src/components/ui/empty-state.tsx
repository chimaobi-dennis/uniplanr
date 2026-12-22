import type { ReactNode } from "react";
import { cn } from "./cn";

export function EmptyState({ icon, title, body, action, tone = "empty", className }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode; tone?: "empty" | "error"; className?: string }) {
  return (
    <div role={tone === "error" ? "alert" : undefined} className={cn("flex flex-col items-center rounded-3xl border border-dashed px-6 py-12 text-center", tone === "error" ? "border-danger/40" : "border-ink/20", className)}>
      {icon && <div aria-hidden className="mb-4 grid size-12 place-items-center rounded-full bg-lilac">{icon}</div>}
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      {body && <p className="mt-1 max-w-sm text-sm text-muted">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
