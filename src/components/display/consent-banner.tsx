"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export type ConsentChoice = "granted" | "denied";
export const CONSENT_KEY = "uniplanr.analytics-consent";

const listeners = new Set<() => void>();
const read = (): ConsentChoice | null => {
  try {
    const v = localStorage.getItem(CONSENT_KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
};
export function setConsent(c: ConsentChoice) {
  try {
    localStorage.setItem(CONSENT_KEY, c);
  } catch {}
  listeners.forEach((l) => l());
}
export function useConsent() {
  return useSyncExternalStore(
    (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    read,
    () => "pending" as const, // server snapshot: never assume consent
  );
}

/** Renders analytics (or any non-essential script) children only after the visitor accepted. */
export function AnalyticsGate({ children }: { children: ReactNode }) {
  return useConsent() === "granted" ? <>{children}</> : null;
}

/** Equal-weight Accept / Decline; nothing non-essential loads before a choice. In normal flow at the top of the page (never fixed), so it cannot cover composers or buttons. */
export function ConsentBanner({ privacyHref = "/privacy" }: { privacyHref?: string }) {
  const consent = useConsent();
  if (consent === "granted" || consent === "denied") return null;
  return (
    <section aria-label="Cookie consent" className="bg-ink px-4 py-3 text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2"><p className="flex-1 text-sm">
        We use essential cookies to run Uniplanr. With your OK we also use analytics to see which pages help students. See our{" "}
        <a href={privacyHref} className="underline">privacy policy</a>.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setConsent("granted")}>Accept analytics</Button>
        <Button size="sm" variant="outline" onClick={() => setConsent("denied")}>Decline</Button>
      </div>
      </div>
    </section>
  );
}
