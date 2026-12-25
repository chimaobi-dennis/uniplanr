"use client";
import { saveUrlAsFile } from "@/lib/download";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select, type SelectOption } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { addPhoneAction, deleteAccountAction, exportDataAction, saveNotificationSettingsAction, setSmsConsentAction, verifyPhoneAction } from "../_actions";
import { REMINDER_TYPES, type ChannelMatrix, type SmsState } from "../_lib/settings";

export interface SettingsFormProps { matrix: ChannelMatrix; quietStart: string; quietEnd: string; timeZone: string; timeZones: SelectOption[]; sms: SmsState; phoneMasked?: string; smsOptedIn: boolean }

export function SettingsForm(p: SettingsFormProps) {
  const { toast } = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [matrix, setMatrix] = useState(p.matrix);
  const [qs, setQs] = useState(p.quietStart), [qe, setQe] = useState(p.quietEnd), [tz, setTz] = useState(p.timeZone);
  const [phone, setPhone] = useState(""), [code, setCode] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const say = (r: { ok: boolean; error?: string }, ok: string) => toast(r.ok ? { tone: "success", title: ok } : { tone: "error", title: r.error ?? "Failed" });
  const toggle = (type: string, ch: "email" | "in_app" | "sms", v: boolean) => setMatrix((m) => ({ ...m, [type]: { ...m[type as keyof ChannelMatrix], [ch]: v } }));

  return (
    <div className="space-y-10" aria-busy={pending}>
      <section aria-labelledby="notif-h" className="space-y-4">
        <h2 id="notif-h" className="font-display text-lg font-semibold">Reminders</h2>
        <div className="overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm">
          <thead><tr className="text-xs uppercase text-muted"><th className="py-2 pr-2">Reminder</th><th className="px-2">Email</th><th className="px-2">In app</th><th className="px-2">SMS</th></tr></thead>
          <tbody>{REMINDER_TYPES.map((r) => (
            <tr key={r.key} className="border-t border-ink/10">
              <th scope="row" className="py-3 pr-2 font-medium">{r.label}<span className="block text-xs font-normal text-muted">{r.help}</span></th>
              {(["email", "in_app", "sms"] as const).map((ch) => (
                <td key={ch} className="px-2">
                  <input type="checkbox" className="size-5" aria-label={`${r.label} by ${ch === "in_app" ? "in app" : ch}`} checked={matrix[r.key][ch]} disabled={ch === "sms" && !p.sms.available} onChange={(e) => toggle(r.key, ch, e.target.checked)} />
                </td>
              ))}
            </tr>))}</tbody>
        </table></div>
        {p.sms.reason === "pro_feature" && <p className="rounded-2xl bg-lilac p-3 text-sm">SMS reminders are a <strong>Pro</strong> feature. <Link className="font-semibold underline" href="/pricing?from=sms">Upgrade</Link>. Email and in-app reminders stay free.</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Quiet hours start" type="time" value={qs} onChange={(e) => setQs(e.target.value)} />
          <Input label="Quiet hours end" type="time" value={qe} onChange={(e) => setQe(e.target.value)} />
          <Select label="Time zone" value={tz} onChange={(e) => setTz(e.target.value)} options={p.timeZones} hint="Quiet hours follow this time zone" />
        </div>
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        <Button variant="dark" loading={pending} onClick={() => start(async () => { const r = await saveNotificationSettingsAction({ matrix, quietStart: qs, quietEnd: qe, timeZone: tz }); setErr(r.ok ? null : r.error); say(r, "Settings saved"); })}>Save reminders</Button>
      </section>

      {p.sms.reason !== "pro_feature" && (
        <section aria-labelledby="sms-h" className="space-y-3">
          <h2 id="sms-h" className="font-display text-lg font-semibold">Phone for SMS</h2>
          {p.phoneMasked ? <p className="text-sm">Verified number: <strong>{p.phoneMasked}</strong></p> : (
            <div className="space-y-3">
              <Input label="Phone number with country code" inputMode="tel" placeholder="+234 80 1234 5678" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <Button variant="outline" onClick={() => start(async () => say(await addPhoneAction(phone), "Code sent"))}>Send code</Button>
              <Input label="Verification code" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} />
              <Button variant="outline" onClick={() => start(async () => say(await verifyPhoneAction(code), "Phone verified"))}>Verify</Button>
            </div>
          )}
          {p.phoneMasked && <Checkbox label="Text me deadline reminders (reply STOP any time)" checked={p.smsOptedIn} onChange={(e) => start(async () => say(await setSmsConsentAction(e.target.checked), "Saved"))} />}
        </section>
      )}

      <section aria-labelledby="more-h" className="space-y-2">
        <h2 id="more-h" className="font-display text-lg font-semibold">More</h2>
        <ul className="list-disc pl-5 text-sm"><li><Link className="underline" href="/chats">Chat history</Link></li><li><Link className="underline" href="/activity">Activity: who changed what</Link></li><li><Link className="underline" href="/settings/portal-access">Portal access sharing</Link></li></ul>
      </section>

      <section aria-labelledby="priv-h" className="space-y-3">
        <h2 id="priv-h" className="font-display text-lg font-semibold">Your data</h2>
        <Button variant="outline" onClick={() => start(async () => { const r = await exportDataAction(); if (r.ok && r.data) saveUrlAsFile(r.data.downloadUrl, "uniplanr-my-data.json"); else say(r, ""); })}>Download my data</Button>
        <div className="space-y-2 rounded-2xl border border-danger/30 p-4">
          <p className="text-sm font-semibold text-danger">Delete my account</p>
          <p className="text-xs text-muted">This removes your profile, plan, chats and documents. It cannot be undone.</p>
          <Input label="Type DELETE to confirm" value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} />
          <Button variant="danger" disabled={confirmDelete.trim().toUpperCase() !== "DELETE"} onClick={() => start(async () => { const r = await deleteAccountAction(confirmDelete); if (r.ok) router.push("/"); else say(r, ""); })}>Delete account</Button>
        </div>
      </section>
    </div>
  );
}
