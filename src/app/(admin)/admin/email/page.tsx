import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import Link from "next/link";
import { guardPage, getAdminRuntime, canRole } from "@/modules/admin";
import { ActionForm, Badge, Card, Field, Hidden, Notice, PageHeader, Select, Stat, Submit, Table, Td, TextArea, statusTone, when, one, type SP } from "../../_ui";
import { retry, saveSettings, saveTemplate, setRule, testProvider, testSend } from "./actions";

const TABS = ["queue", "rules", "templates", "settings"] as const;
export default async function EmailPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("email.read");
  const sp = await searchParams; const tab = (TABS as readonly string[]).includes(one(sp.tab) ?? "") ? one(sp.tab)! : "queue";
  const rt = getAdminRuntime(); const c = rt.comms;
  const [st, commsSettings, queue, rules, templates] = await Promise.all([c.stats(), c.settings(), tab === "queue" ? c.queue() : [], tab === "rules" ? c.rules() : [], tab === "templates" ? c.templates() : []]);
  const previews = new Map(await Promise.all(templates.map(async (t) => [t.key, await c.preview(t.key, {})] as const)));
  const real = c.source === "real";
  const can = (p: Parameters<typeof canRole>[1]) => canRole(ctx.actor.roles, p);
  return (
    <>
      <PageHeader title="Email, SMS and notifications" desc="Edits here are what the next send uses: templates, rule cadences and send limits are read by the notifications module. Sending honours consent, plan and quiet hours." actions={c.source === "demo" ? <Badge tone="amber">demo data</Badge> : undefined} />
      <Notice sp={sp as { ok?: string; error?: string }} />
      <div className="mb-4 grid grid-cols-2 gap-3 min-[1100px]:grid-cols-4"><Stat label="Delivered/sent" value={st.sent} /><Stat label="Failed/bounced" value={st.failed} hint={`${st.failurePct}% (alert at ${commsSettings.alertThresholdFailurePct}%)`} /><Stat label="SMS cost" value={`$${(st.smsCostMicroUsd / 1e6).toFixed(2)}`} /><Stat label="Daily limit" value={commsSettings.dailySendLimit} /></div>
      <nav className="mb-4 flex gap-1 border-b border-black/10" aria-label="Email sections">{TABS.map((t) => <Link key={t} href={`/admin/email?tab=${t}`} aria-current={tab === t ? "page" : undefined} className={`px-3 py-2 capitalize ${tab === t ? "border-b-2 border-ink font-medium" : "text-muted"}`}>{t}</Link>)}</nav>
      {tab === "queue" && <Table head={["To", "Template", "Channel", "Status", "Attempts", "When", "Error", ""]}>{queue.map((q) => <tr key={q.id}><Td>{q.to}</Td><Td>{q.templateKey}</Td><Td>{q.channel}</Td><Td><Badge tone={statusTone(q.status)}>{q.status}</Badge></Td><Td>{q.attempts}</Td><Td>{when(q.at)}</Td><Td>{q.error}</Td><Td>{can("email.queue.retry") && (q.status === "failed" || q.status === "bounced") && <Form action={retry}><Hidden name="id" value={q.id} /><Submit>Retry</Submit></Form>}</Td></tr>)}</Table>}
      {tab === "rules" && <Table head={["Rule", "Cadence", "Channels", "Last run", "Sent/failed", "Enabled"]}>{rules.map((r) => <tr key={r.key}><Td>{r.name}</Td><Td>{r.cadence}</Td><Td>{r.channels.join(", ")}</Td><Td>{when(r.lastRunAt)}</Td><Td>{r.lastRunSent ?? "—"} / {r.lastRunFailed ?? "—"}</Td>
        <Td>{can("email.rules.edit") ? <Form action={setRule} className="flex items-center gap-2"><Hidden name="key" value={r.key} /><input name="cadence" defaultValue={r.cadence} className="w-44 rounded border border-black/15 px-2 py-1" aria-label={`Cadence for ${r.name}`} /><label><input type="checkbox" name="enabled" defaultChecked={r.enabled} /> on</label><Submit>Save</Submit></Form> : <Badge tone={r.enabled ? "green" : "gray"}>{r.enabled ? "on" : "off"}</Badge>}</Td></tr>)}</Table>}
      {tab === "templates" && <div className="grid gap-3">{templates.map((t) => { const pv = previews.get(t.key)!; return <Card key={t.key} title={`${t.name} · ${t.channel}`}><p className="text-sm"><b>{pv.subject}</b></p><p className="text-sm text-muted">{pv.body}</p><p className="mt-1 text-xs text-muted">Variables: {t.vars.join(", ") || "none"} · updated {when(t.updatedAt)} by {t.updatedBy}</p>
        <div className="mt-2 grid gap-2">{can("email.templates.edit") && <ActionForm title="Edit" action={saveTemplate}><Hidden name="key" value={t.key} /><Hidden name="channel" value={t.channel} /><Field label="Name" name="name" defaultValue={t.name} /><Field label="Subject" name="subject" defaultValue={t.subject} /><TextArea label="Body ({{variables}})" name="body" defaultValue={t.body} /></ActionForm>}
          {can("email.send_test") && <ActionForm title="Send test" action={testSend}><Hidden name="key" value={t.key} /><Field label="To" name="to" type="email" required /></ActionForm>}</div></Card>; })}
        {can("email.templates.edit") && !real && <div className="max-w-xl"><ActionForm title="New template" action={saveTemplate}><Field label="Key" name="key" required placeholder="payment.failed" /><Field label="Name" name="name" required /><Select label="Channel" name="channel" options={["email", "sms", "in_app"]} /><Field label="Subject" name="subject" /><TextArea label="Body" name="body" required /></ActionForm></div>}</div>}
      {tab === "settings" && <div className="grid max-w-xl gap-4">{can("email.rules.edit") && <ActionForm title="Send limits, alerts and quiet hours" action={saveSettings}><Field label="Daily send limit" name="dailySendLimit" type="number" defaultValue={commsSettings.dailySendLimit} /><Field label="Alert threshold (failure %)" name="alertThresholdFailurePct" type="number" defaultValue={commsSettings.alertThresholdFailurePct} /><Field label="Quiet hours start" name="quietHoursStart" defaultValue={commsSettings.quietHoursStart} /><Field label="Quiet hours end" name="quietHoursEnd" defaultValue={commsSettings.quietHoursEnd} /></ActionForm>}
        {can("email.providers.test") && <Card title="Provider tests"><div className="flex gap-2">{(["brevo", "sms"] as const).map((w) => <Form key={w} action={testProvider}><Hidden name="which" value={w} /><Submit>Test {w}</Submit></Form>)}</div></Card>}</div>}
    </>
  );
}
