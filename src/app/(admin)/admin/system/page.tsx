import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage, getAdminRuntime, canRole } from "@/modules/admin";
import { ActionForm, Badge, Card, Field, Hidden, LinkButton, Notice, PageHeader, Submit, Table, Td, statusTone, when, type SP } from "../../_ui";
import { retryJob, saveSite, setFlag } from "./actions";

export default async function SystemPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("system.read");
  const sys = getAdminRuntime().system;
  const [flags, site, jobs] = await Promise.all([sys.flags(), sys.site(), sys.jobs()]);
  const can = (p: Parameters<typeof canRole>[1]) => canRole(ctx.actor.roles, p);
  return (
    <>
      <PageHeader title="System" desc="Settings never include secrets: keys live in the environment or the encrypted provider store. Maintenance mode and the flags below take effect within about 10 seconds." actions={<>{sys.source === "demo" && <Badge tone="amber">demo data</Badge>}{can("audit.read") ? <LinkButton href="/admin/system/audit">Audit log</LinkButton> : null}</>} />
      <Notice sp={await searchParams as { ok?: string; error?: string }} />
      <div className="grid gap-4 min-[1100px]:grid-cols-2">
        <Card title="Feature flags"><Table head={["Flag", "State", "Rollout", ""]}>{flags.map((f) => (
          <tr key={f.key}><Td>{f.key}<div className="text-xs text-muted">{f.description}</div></Td><Td><Badge tone={f.enabled ? "green" : "gray"}>{f.enabled ? "on" : "off"}</Badge></Td><Td>{f.rolloutPct}%</Td>
            <Td>{can("system.flags.edit") && <Form action={setFlag} className="flex items-center gap-2"><Hidden name="key" value={f.key} /><label><input type="checkbox" name="enabled" defaultChecked={f.enabled} /> on</label><input aria-label={`Rollout for ${f.key}`} name="rolloutPct" type="number" min={0} max={100} defaultValue={f.rolloutPct} className="w-16 rounded border border-black/15 px-1 py-0.5" /><Submit>Save</Submit></Form>}</Td></tr>))}</Table></Card>
        <Card title="Jobs"><Table head={["Job", "Status", "Last run", "Retries", ""]}>{jobs.map((j) => (
          <tr key={j.id}><Td>{j.name}{j.error && <div className="text-xs text-red-700">{j.error}</div>}</Td><Td><Badge tone={statusTone(j.status)}>{j.status}</Badge></Td><Td>{when(j.lastRunAt)}</Td><Td>{j.retries}</Td>
            <Td>{can("system.jobs.retry") && j.status === "failed" && <Form action={retryJob}><Hidden name="id" value={j.id} /><Submit>Retry</Submit></Form>}</Td></tr>))}</Table></Card>
      </div>
      {can("system.settings.edit") && <div className="mt-4 max-w-2xl"><ActionForm title="Site, support and retention settings" action={saveSite}>
        <div className="grid grid-cols-2 gap-3"><Field label="Site name" name="siteName" defaultValue={site.siteName} /><Field label="Support email" name="supportEmail" type="email" defaultValue={site.supportEmail} /><Field label="Support WhatsApp" name="supportWhatsApp" defaultValue={site.supportWhatsApp} /><Field label="Support hours" name="supportHours" defaultValue={site.supportHours} />
          <Field label="Audit retention (days, min 365)" help="Stored. The retention job is not built yet." name="auditRetentionDays" type="number" defaultValue={site.auditRetentionDays} /><Field label="Soft-delete window (days)" help="Stored. The purge job reads its own default." name="softDeleteRetentionDays" type="number" defaultValue={site.softDeleteRetentionDays} /><Field label="Chat retention (days)" help="Stored. The retention job is not built yet." name="chatRetentionDays" type="number" defaultValue={site.chatRetentionDays} />
          <div className="grid gap-1 pt-6"><label><input type="checkbox" name="maintenanceMode" defaultChecked={site.maintenanceMode} /> Maintenance mode (students see a notice; staff and sign-in keep working)</label><label><input type="checkbox" name="emailVerificationRequired" defaultChecked={site.emailVerificationRequired} /> Require email verification</label></div></div></ActionForm></div>}
    </>
  );
}
