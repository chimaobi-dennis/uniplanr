import type { ReactNode } from "react";

export const inputCls = "w-full rounded-xl border border-ink/20 bg-white px-4 py-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
export const btnCls = "inline-flex w-full items-center justify-center rounded-full bg-brand px-6 py-3 text-sm font-semibold text-ink transition-colors hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";

export function AuthCard({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <section className="mx-auto w-full max-w-md px-6 py-16">
      <h1 className="font-heading text-3xl font-semibold">{title}</h1>
      {intro ? <p className="mt-2 text-sm text-ink/70">{intro}</p> : null}
      <div className="mt-8 space-y-4">{children}</div>
    </section>
  );
}
export const Field = ({ label, name, type = "text", autoComplete, required = true, hint, defaultValue }: { label: string; name: string; type?: string; autoComplete?: string; required?: boolean; hint?: string; defaultValue?: string }) => (
  <label className="block text-sm font-medium">
    {label}
    <input className={`${inputCls} mt-1`} name={name} type={type} autoComplete={autoComplete} required={required} defaultValue={defaultValue}
      {...(type === "password" ? { minLength: 8 } : {})} />
    {hint ? <span className="mt-1 block text-xs font-normal text-ink/60">{hint}</span> : null}
  </label>
);
export const ErrorNote = ({ message }: { message?: string }) =>
  message ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{message}</p> : null;
export const InfoNote = ({ children }: { children: ReactNode }) => <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{children}</p>;

/** Cloudflare Turnstile: renders only when a site key is configured; the widget fills `cf-turnstile-response`. */
export function BotWidget() {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (!key) return null;
  return (
    <>
      <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer />
      <div className="cf-turnstile" data-sitekey={key} />
    </>
  );
}
export const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
