"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { revokePortalAccessAction, sharePortalAccessAction } from "../_actions";
import { PORTAL_SHARING_CONSENT, SHARE_EXPIRY_OPTIONS } from "../_lib/sharing";

export interface PortalAccessPanelProps { active?: { sharedAt: string; expiresAt: string }; history: { at: string; action: string; by: string }[] }

export function PortalAccessPanel({ active, history }: PortalAccessPanelProps) {
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [consent, setConsent] = useState(false);
  const [days, setDays] = useState("7");
  const [error, setError] = useState<string | null>(null);

  function share(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const input = { username: String(f.get("username") ?? ""), password: String(f.get("password") ?? ""), consent, days: Number(days) };
    start(async () => {
      const r = await sharePortalAccessAction(input);
      if (r.ok) { form.reset(); setConsent(false); setError(null); toast({ tone: "success", title: "Shared. You can revoke at any time." }); } else setError(r.error);
    });
  }

  return (
    <div className="space-y-6">
      {active ? (
        <div className="space-y-3 rounded-2xl bg-lilac p-4">
          <p className="font-semibold">Sharing is on</p>
          <p className="text-sm">Until {new Date(active.expiresAt).toLocaleDateString("en-GB", { dateStyle: "long" })}. Only you and your assigned advisor can see it.</p>
          <Button variant="danger" loading={pending} onClick={() => start(async () => { const r = await revokePortalAccessAction(); toast(r.ok ? { tone: "success", title: "Revoked. The stored login is deleted." } : { tone: "error", title: r.error }); })}>Revoke now</Button>
        </div>
      ) : (
        <form onSubmit={share} className="space-y-4" autoComplete="off">
          <h2 className="font-display text-lg font-semibold">{PORTAL_SHARING_CONSENT.title}</h2>
          <p className="rounded-2xl bg-ink/5 p-3 text-sm">{PORTAL_SHARING_CONSENT.alternativesFirst}</p>
          <ul className="list-disc space-y-1 pl-5 text-sm">{PORTAL_SHARING_CONSENT.points.map((t) => <li key={t}>{t}</li>)}</ul>
          <Input name="username" label="Portal username or email" autoComplete="off" />
          <Input name="password" label="Portal password" type="password" autoComplete="new-password" hint="Use a password you use nowhere else." />
          <Select label="Share for" value={days} onChange={(e) => setDays(e.target.value)} options={SHARE_EXPIRY_OPTIONS.map((o) => ({ value: String(o.days), label: o.label }))} />
          <Checkbox label={PORTAL_SHARING_CONSENT.checkboxLabel} checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <Button type="submit" variant="dark" loading={pending} disabled={!consent}>Share with my advisor</Button>
        </form>
      )}
      <section aria-labelledby="hist-h"><h2 id="hist-h" className="mb-2 font-display text-lg font-semibold">Access history</h2>
        {history.length === 0 ? <p className="text-sm text-muted">Nothing shared yet.</p> : <ul className="space-y-1 text-sm">{history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}: {h.action.replace(/_/g, " ")} by {h.by}</li>)}</ul>}</section>
    </div>
  );
}
