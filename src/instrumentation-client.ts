import { scrubSentryEvent } from "@/lib/log/sentry-scrub";

// Browser error reports: off unless NEXT_PUBLIC_SENTRY_DSN is set at build time (the check is inlined, so nothing loads otherwise).
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  void import("@sentry/nextjs").then((Sentry) => Sentry.init({ dsn, tracesSampleRate: 0, replaysSessionSampleRate: 0, replaysOnErrorSampleRate: 0, beforeSend: (ev) => scrubSentryEvent(ev) }));
}
