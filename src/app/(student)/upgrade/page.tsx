import type { Metadata } from "next";
import { Form } from "@/components/ui/form";
import { SubmitButton } from "@/components/ui/submit-button";
import { ButtonLink } from "@/components/ui/button";
import { apis } from "../_lib/apis";
import { loadStudent } from "../_lib/context";
import { formatMoney, pricesFor } from "../_lib/pricing";
import { startCheckout } from "./actions";

export const metadata: Metadata = { title: "Upgrade · Uniplanr" };

type SP = Promise<{ plan?: string; period?: string; country?: string; cancelled?: string }>;

export default async function UpgradePage({ searchParams }: { searchParams: SP }) {
  const q = await searchParams;
  const { userId, profile, entitlements } = await loadStudent("/upgrade");
  const billing = (await apis()).billing;
  const country = (/^[A-Za-z]{2}$/.test(q.country ?? "") ? q.country!.toUpperCase() : profile?.personal.residenceCountry ?? profile?.personal.nationality) ?? null;
  const [plans, terms, payable] = await Promise.all([billing.listPlans(country), billing.termsStatus(userId), billing.paymentsAvailable(country)]);
  const paid = plans.filter((p) => p.key !== "free");
  const chosen = paid.find((p) => p.key === q.plan) ?? paid[0];
  const period = q.period === "season_pass" ? "season_pass" : "monthly";
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="font-display text-2xl font-semibold">Upgrade</h1>
      <p className="text-sm text-muted">You are on <strong>{entitlements.plan}</strong>. Your admission, visa and pre-arrival steps stay free whatever you choose.</p>
      {q.cancelled && <p role="status" className="rounded-2xl bg-lilac p-3 text-sm">Payment cancelled. Nothing was charged.</p>}
      {!chosen ? <p role="status" className="rounded-2xl bg-lilac p-4 text-sm">There are no paid plans to show right now.</p>
        : !payable ? (
          <div role="status" className="space-y-3 rounded-2xl bg-lilac p-4 text-sm">
            <p><strong>Payments are not enabled yet.</strong> Nothing can be charged, so there is no pay button. You can keep using your current plan.</p>
            <ButtonLink href="/pricing" variant="outline">See plans</ButtonLink>
          </div>
        ) : (
          <Form action={startCheckout} className="space-y-4">
            <input type="hidden" name="country" value={country ?? ""} />
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Plan</legend>
              {paid.map((p) => {
                const pr = pricesFor(p);
                return (
                  <label key={p.key} className="flex items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-white p-4">
                    <span className="flex items-center gap-3"><input type="radio" name="plan" value={p.key} defaultChecked={p.key === chosen.key} /><span className="font-medium">{p.name}</span></span>
                    <span className="text-sm text-muted">{pr.monthly ? formatMoney(pr.monthly) + " / month" : "no monthly price"}{pr.season ? ` · ${formatMoney(pr.season)} season` : ""}</span>
                  </label>
                );
              })}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Billing</legend>
              <label className="flex items-center gap-2 text-sm"><input type="radio" name="period" value="monthly" defaultChecked={period === "monthly"} /> Monthly</label>
              <label className="flex items-center gap-2 text-sm"><input type="radio" name="period" value="season_pass" defaultChecked={period === "season_pass"} /> Season pass (one payment for the application season)</label>
            </fieldset>
            <details className="rounded-2xl border border-ink/10 bg-white p-4 text-sm">
              <summary className="cursor-pointer font-medium">{terms.title} (version {terms.version})</summary>
              <div className="mt-3 space-y-3">{terms.sections.map((s) => <div key={s.heading}><h3 className="font-semibold">{s.heading}</h3><p className="text-muted">{s.body}</p></div>)}</div>
            </details>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="acceptTerms" className="mt-1" defaultChecked={terms.accepted} /> I have read and accept the terms of use{terms.accepted ? " (already accepted)" : ""}.</label>
            <p className="text-xs text-muted">You will pay on the payment provider&apos;s own page. Uniplanr does not see your card details.</p>
            <SubmitButton>Continue to payment</SubmitButton>
          </Form>
        )}
    </div>
  );
}
