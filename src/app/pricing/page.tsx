import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Check } from "lucide-react";
import { getContainer } from "@/server/container";
import { ButtonLink } from "@/components/ui/button";
import { FEATURE_LINES, formatMoney, pricesFor } from "@/app/(student)/_lib/pricing";

export const metadata: Metadata = { title: "Plans · Uniplanr", description: "Free to plan your admission. Pro and Premium add scholarship matching, AI drafting and a human advisor." };

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ country?: string; from?: string }> }) {
  await connection();
  const q = await searchParams;
  const country = /^[A-Za-z]{2}$/.test(q.country ?? "") ? q.country!.toUpperCase() : null;
  const c = await getContainer();
  const plans = await c.apis.billing.listPlans(country);
  const payable = await c.apis.billing.paymentsAvailable(country);
  return (
    <main id="main" className="mx-auto w-full max-w-5xl px-4 py-12">
      <h1 className="font-display text-3xl font-semibold">Plans</h1>
      <p className="mt-2 max-w-2xl text-muted">Your admission, visa and pre-arrival steps are free, on every plan. Paid plans add scholarship matching, AI drafting and human help. Uniplanr never submits an application for you and never collects a university application fee.</p>
      {!payable && <p role="status" className="mt-4 rounded-2xl bg-lilac p-4 text-sm">Paid plans are not open yet. You can use Free today; this page will show a pay button when payments are switched on.</p>}
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {plans.map((p) => {
          const { monthly, season } = pricesFor(p);
          return (
            <section key={p.key} aria-labelledby={`plan-${p.key}`} className="flex flex-col rounded-3xl border border-ink/10 bg-white p-6">
              <h2 id={`plan-${p.key}`} className="font-display text-xl font-semibold">{p.name}</h2>
              <p className="mt-2 text-2xl font-semibold">{p.key === "free" ? "Free" : monthly ? <>{formatMoney(monthly)}<span className="text-sm font-normal text-muted"> / month</span></> : "Not priced yet"}</p>
              {season && <p className="text-sm text-muted">or {formatMoney(season)} for the whole application season</p>}
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex gap-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0" />Admission, visa and pre-arrival steps</li>
                <li className="flex gap-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0" />{p.limits.documentsPerPeriod === null ? "Unlimited documents" : `${p.limits.documentsPerPeriod} document${p.limits.documentsPerPeriod === 1 ? "" : "s"}`} with {p.limits.revisionsPerDocument} revision{p.limits.revisionsPerDocument === 1 ? "" : "s"} each</li>
                {FEATURE_LINES.filter((f) => f.key !== "aiDocuments" && p.features[f.key]).map((f) => <li key={f.key} className="flex gap-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0" />{f.label}</li>)}
                {p.limits.smsMonthlyCap > 0 && <li className="flex gap-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0" />{p.limits.smsMonthlyCap} SMS reminders a month</li>}
              </ul>
              <div className="mt-auto pt-6">
                {p.key === "free" ? <ButtonLink href="/register" variant="outline">Start free</ButtonLink>
                  : payable && monthly ? <ButtonLink href={`/upgrade?plan=${p.key}&period=monthly${country ? `&country=${country}` : ""}`}>Choose {p.name}</ButtonLink>
                  : <span className="text-sm text-muted">Not open yet</span>}
              </div>
            </section>
          );
        })}
      </div>
      <p className="mt-8 text-sm text-muted">Prices shown {country ? `for ${country}` : "in the default currency"}. <Link className="underline" href="/pricing?country=NG">Show Nigeria prices</Link> · <Link className="underline" href="/pricing">Default</Link></p>
    </main>
  );
}
