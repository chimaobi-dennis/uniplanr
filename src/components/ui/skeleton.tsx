import { cn } from "./cn";

/** Decorative placeholder; wrap groups in a region with aria-busy and a visible/sr-only loading label. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("up-skeleton rounded-xl bg-ink/10", className)} />;
}

export function SkeletonText({ lines = 3, label = "Loading" }: { lines?: number; label?: string }) {
  return (
    <div role="status" aria-busy="true" className="space-y-2">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-4", i === lines - 1 ? "w-2/3" : "w-full")} />
      ))}
    </div>
  );
}

/** Three softly bouncing dots for inline waits (buttons, running tool cards). Never a spinner. */
export function InlineLoading({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex items-center gap-0.5", className)}>
      {[0, 1, 2].map((i) => (
        <span key={i} className="up-dot size-1 rounded-full bg-current" />
      ))}
    </span>
  );
}

/** Wraps a page-level skeleton: one polite status for assistive tech, content hidden from them. */
export function SkeletonRegion({ label = "Loading", className, children }: { label?: string; className?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
