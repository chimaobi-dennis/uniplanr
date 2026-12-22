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

/** Equal-weight Accept / Decline; nothing non-essential loads before a choice. */
export function ConsentBanner({ privacyHref = "/privacy" }: { privacyHref?: string }) {
  const consent = useConsent();
  if (consent === "granted" || consent === "denied") return null;
  return (
    <section aria-label="Cookie consent" className="fixed inset-x-3 bottom-3 z-[90] mx-auto max-w-3xl rounded-3xl bg-ink p-5 text-white shadow-2xl">
      <p className="text-sm">
        We use essential cookies to run Uniplanr. With your OK we also use analytics to see which pages help students. See our{" "}
        <a href={privacyHref} className="underline">privacy policy</a>.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setConsent("granted")}>Accept analytics</Button>
        <Button size="sm" variant="outline" onClick={() => setConsent("denied")}>Decline</Button>
      </div>
    </section>
  );
}
