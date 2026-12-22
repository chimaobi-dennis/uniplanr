import { scrubSentryEvent } from "@/lib/log/sentry-scrub";

export async function register() {
  // Skip during `next build` (no secrets, no database) and outside the Node runtime.
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  // Error reporting is off unless SENTRY_DSN is set; no personal data is ever sent (see lib/log/sentry-scrub.ts).
  if (process.env.SENTRY_DSN && (process.env.NEXT_RUNTIME === "nodejs" || process.env.NEXT_RUNTIME === "edge")) {
    const Sentry = await import("@sentry/nextjs");
    Sentry.init({
      dsn: process.env.SENTRY_DSN, environment: process.env.APP_ENV ?? process.env.NODE_ENV,
      tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0), beforeSend: (ev) => scrubSentryEvent(ev),
    });
  }
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startServer } = await import("@/composition");
  await startServer();
}

/** Server-side render, action and route errors reach Sentry through Next's hook, only when the DSN is set. */
export async function onRequestError(...args: unknown[]) {
  if (!process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/nextjs");
  (Sentry.captureRequestError as (...a: unknown[]) => void)(...args);
}
