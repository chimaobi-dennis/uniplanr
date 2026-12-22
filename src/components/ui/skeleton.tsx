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
