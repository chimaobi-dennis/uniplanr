"use client";
import { useSyncExternalStore } from "react";
import type { ComponentProps } from "react";

/**
 * Local stand-in with the same props as WS-C's `Button` (`@/components/ui/button`, branch claude/design-system-c50c62).
 * TODO(integration): replace this file's import sites with `@/components/ui/button` once WS-C is merged.
 */
const noSubscribe = () => () => {};
type Variant = "primary" | "dark" | "outline" | "ghost" | "danger";
const V: Record<Variant, string> = {
  primary: "bg-brand text-ink hover:bg-brand-strong", dark: "bg-ink text-white hover:bg-ink-soft", outline: "border border-ink/20 bg-white text-ink hover:border-ink",
  ghost: "text-ink hover:bg-ink/5", danger: "bg-danger text-white hover:opacity-90",
};
export function Button({ variant = "primary", size = "md", loading, className = "", disabled, children, type = "button", ...rest }: ComponentProps<"button"> & { variant?: Variant; size?: "sm" | "md"; loading?: boolean }) {
  // Disabled until React has attached handlers: a click on the server-rendered button before hydration would be lost silently.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return (
    <button {...rest} type={type} disabled={disabled || loading || !hydrated} aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 ${V[variant]} ${size === "sm" ? "min-h-9 px-4 py-1.5 text-sm" : "min-h-11 px-6 py-3 text-sm"} ${className}`}>
      {loading && <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />}
      {children}
    </button>
  );
}
