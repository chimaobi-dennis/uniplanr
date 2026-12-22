import { cn } from "@/components/ui/cn";

/** Students see percentages and counts, never tokens. `limit: null` means fair use (no bar). */
export function UsageMeter({ label, used, limit, unit, resetsLabel }: { label: string; used: number; limit: number | null; unit?: string; resetsLabel?: string }) {
  if (limit === null) {
    return (
      <p className="text-sm"><span className="font-medium">{label}</span>: <span className="text-muted">fair use{unit ? ` (${used} ${unit} so far)` : ""}</span></p>
    );
  }
  const pct = limit === 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));
  const high = pct >= 90;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted">{unit ? `${used} of ${limit} ${unit}` : `${pct}% used`}</span>
      </div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} aria-valuetext={`${used} of ${limit}${unit ? ` ${unit}` : ""} used`} className="h-2 overflow-hidden rounded-full bg-ink/10">
        <div className={cn("h-full rounded-full transition-[width] duration-500", high ? "bg-danger" : "bg-ink")} style={{ width: `${pct}%` }} />
      </div>
      {resetsLabel && <p className="text-xs text-muted">{resetsLabel}</p>}
    </div>
  );
}
