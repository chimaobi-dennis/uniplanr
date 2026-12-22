import type { ReactNode } from "react";

/** Live profile / plan / documents panel next to the chat. ChatShell turns it into a bottom sheet on mobile. */
export function SidePanel({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <h2 className="border-b border-ink/10 px-5 py-4 font-display text-base font-semibold">{title}</h2>
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">{children}</div>
      {footer && <div className="border-t border-ink/10 px-5 py-4">{footer}</div>}
    </div>
  );
}
