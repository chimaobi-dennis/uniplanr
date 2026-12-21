"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { cn } from "./cn";

export type ToastTone = "info" | "success" | "error";
type ToastItem = { id: number; tone: ToastTone; title: string; body?: string };
type ToastApi = { toast: (t: { tone?: ToastTone; title: string; body?: string; durationMs?: number }) => void };

const Ctx = createContext<ToastApi | null>(null);
let seq = 0;

export function useToast(): ToastApi {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

const icons = { info: Info, success: CheckCircle2, error: TriangleAlert };
const tones: Record<ToastTone, string> = { info: "border-ink/15", success: "border-success/40", error: "border-danger/40" };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const api = useMemo<ToastApi>(
    () => ({
      toast: ({ tone = "info", title, body, durationMs = 6000 }) => {
        const id = ++seq;
        setItems((l) => [...l, { id, tone, title, body }]);
        if (durationMs > 0) setTimeout(() => dismiss(id), durationMs);
      },
    }),
    [dismiss],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      {/* Polite live region: announced without stealing focus. */}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6">
        {items.map((t) => {
          const Icon = icons[t.tone];
          return (
            <div key={t.id} className={cn("up-enter pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border bg-white p-4 text-sm shadow-xl", tones[t.tone])}>
              <Icon size={18} aria-hidden className="mt-0.5 shrink-0" />
              <div className="flex-1">
                <p className="font-semibold">{t.title}</p>
                {t.body && <p className="mt-0.5 text-muted">{t.body}</p>}
              </div>
              <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(t.id)} className="grid size-7 place-items-center rounded-full hover:bg-ink/5">
                <X size={14} aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}
