import type { LimitStatus, UsageMeter } from "@/modules/documents";

export function LimitMeter({ status }: { status: LimitStatus }) {
  const label = status.wordLimit ? `${status.words} / ${status.wordLimit} words` : status.pageLimit ? `${status.words} words (about ${status.pagesEstimated} of ${status.pageLimit} page${status.pageLimit > 1 ? "s" : ""})` : `${status.words} words (no limit set)`;
  const pct = status.usedRatio === null ? 0 : Math.min(100, Math.round(status.usedRatio * 100));
  const tone = status.state === "over" ? "bg-danger" : status.state === "near" ? "bg-amber-500" : "bg-brand";
  return (
    <div role="status" aria-live="polite" className="text-sm">
      <div className="flex justify-between"><span className="font-medium">{label}</span><span className={status.state === "over" ? "font-semibold text-danger" : "text-ink/60"}>{status.state === "over" ? `${status.over} over the limit` : status.state === "no_limit" ? "" : "within limit"}</span></div>
      {status.usedRatio !== null && <div className="mt-1 h-2 rounded-full bg-ink/10" aria-hidden><div className={`h-2 rounded-full ${tone}`} style={{ width: `${pct}%` }} /></div>}
    </div>
  );
}

export function UsageSummary({ usage }: { usage: UsageMeter }) {
  const docs = usage.documentsLimit === null ? "fair-use unlimited" : `${usage.documentsRemaining} of ${usage.documentsLimit} left`;
  return (
    <div className="rounded-xl border border-ink/10 p-4 text-sm">
      <p className="font-semibold">Your {usage.plan} plan</p>
      <p className="mt-1">AI documents: {docs}. Revisions per document: {usage.revisionsPerDocument}.</p>
      <p className="mt-1 text-ink/60">Existing documents, templates and your own edits are always yours, with or without AI.</p>
      {usage.upgradeOffer && <p className="mt-2 rounded-lg bg-brand/20 p-3">{usage.upgradeOffer.message} <a className="font-semibold underline" href="/pricing">See plans</a></p>}
    </div>
  );
}
