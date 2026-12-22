"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "./cn";

type Placement = "center" | "right" | "bottom";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  placement?: Placement;
  className?: string;
};

const placements: Record<Placement, string> = {
  center: "m-auto w-[min(32rem,calc(100vw-2rem))] rounded-3xl",
  right: "ml-auto mr-0 h-dvh max-h-dvh w-[min(26rem,100vw)] rounded-l-3xl",
  // Bottom sheet: full width, pinned to the bottom edge (mobile friendly).
  bottom: "mx-0 mb-0 mt-auto w-full max-w-none rounded-t-3xl max-h-[85dvh]",
};

/** Modal built on the native <dialog>: focus trap, Escape and inert background come from the browser. */
export function Dialog({ open, onClose, title, description, children, footer, placement = "center", className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // backdrop click
      }}
      className={cn("up-enter overflow-hidden bg-white p-0 text-ink shadow-2xl backdrop:bg-ink/50", placements[placement], className)}
    >
      {open && (
        <div className="flex max-h-[inherit] flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-ink/10 px-6 py-4">
            <div>
              <h2 id={titleId} className="font-display text-lg font-semibold">{title}</h2>
              {description && <p id={descId} className="mt-1 text-sm text-muted">{description}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-ink/5">
              <X size={18} aria-hidden />
            </button>
          </div>
          <div className="overflow-y-auto px-6 py-5 text-sm">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-ink/10 px-6 py-4">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/** Side panel on desktop. */
export function Sheet(props: Omit<DialogProps, "placement">) {
  return <Dialog {...props} placement="right" />;
}

/** Bottom sheet for small screens. */
export function BottomSheet(props: Omit<DialogProps, "placement">) {
  return <Dialog {...props} placement="bottom" />;
}
