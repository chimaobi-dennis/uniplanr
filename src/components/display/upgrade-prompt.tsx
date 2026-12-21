import { Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";

/** Plain props mapped from billing's upgrade hint: feature + requiredPlan + ctaHref. Shown once, never nags. */
export function UpgradePrompt({ title, body, ctaHref, ctaLabel = "See plans", planName, compact }: { title: string; body: string; ctaHref: string; ctaLabel?: string; planName?: string; compact?: boolean }) {
  return (
    <aside aria-label="Upgrade" className={`flex flex-wrap items-center gap-4 rounded-3xl bg-ink text-white ${compact ? "p-4" : "p-6"}`}>
      <Sparkles aria-hidden className="shrink-0 text-brand" />
      <div className="min-w-0 flex-1">
        <p className="font-display font-semibold">{title}{planName && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-ink">{planName}</span>}</p>
        <p className="mt-0.5 text-sm text-white/75">{body}</p>
      </div>
      <ButtonLink href={ctaHref} size="sm">{ctaLabel}</ButtonLink>
    </aside>
  );
}
