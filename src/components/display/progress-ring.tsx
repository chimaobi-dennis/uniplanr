export function ProgressRing({ value, size = 64, label, stroke = 6 }: { value: number; size?: number; label: string; stroke?: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div role="img" aria-label={`${label}: ${pct}%`} className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-ink/10" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} className="stroke-ink transition-[stroke-dashoffset] duration-500" />
      </svg>
      <span aria-hidden className="absolute text-xs font-bold">{pct}%</span>
    </div>
  );
}
