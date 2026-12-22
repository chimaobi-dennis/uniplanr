import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage, getAdminRuntime, canRole, billingReads } from "@/modules/admin";
import { ActionForm, Badge, Card, Field, Hidden, Notice, PageHeader, ReasonField, Select, Submit, when, type SP } from "../../../_ui";
import { configure, saveRouting, setKey, testConnection, verifyWebhook } from "../actions";

export default async function ProvidersPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("billing.providers.read"); // sensitive read: audited by the matrix
  const rt = getAdminRuntime();
  const providers = await billingReads(rt).providers();
  const edit = canRole(ctx.actor.roles, "billing.providers.edit"), test = canRole(ctx.actor.roles, "billing.providers.test");
  const routing = rt.billing.routing()[0];
  return (
    <>
      <PageHeader title="Payment providers" desc="Each provider is off until configured. Keys are write-only: shown masked, never read back, encrypted at rest, every change audited. Environment variables take precedence when set." />
      <Notice sp={await searchParams as { ok?: string; error?: string }} />
      <div className="grid gap-4 min-[1100px]:grid-cols-2">
        {providers.map((p) => (
          <Card key={p.key} title={p.key}>
            <div id={p.key} className="mb-2 flex flex-wrap gap-2"><Badge tone={p.enabled ? "green" : "gray"}>{p.enabled ? "enabled" : "disabled"}</Badge><Badge tone={p.mode === "live" ? "amber" : "blue"}>{p.mode}</Badge>{p.lastTestAt && <Badge tone={p.lastTestOk ? "green" : "red"}>test {p.lastTestOk ? "ok" : "failed"} {when(p.lastTestAt)}</Badge>}{p.webhookVerifiedAt && <Badge tone="green">webhook verified</Badge>}</div>
            <p className="text-xs text-muted">Webhook URL: {p.webhookUrl} · currencies {p.currencies.join(", ")} · countries {p.countries.join(", ")} · methods {p.methods.join(", ")}</p>
            <ul className="my-2 text-sm">{p.keys.map((k) => <li key={k.name}>{k.name}: {k.set ? <span className="font-mono">••••{k.last4}</span> : <span className="text-muted">not set</span>}</li>)}</ul>
            {edit && <div className="grid gap-2">
              <ActionForm title="Set or rotate a key" action={setKey}><Hidden name="provider" value={p.key} /><Select label="Field" name="name" options={p.keys.map((k) => k.name)} /><label className="block text-sm"><span className="mb-1 block font-medium">Value (write-only)</span><input name="value" type="password" autoComplete="new-password" required className="w-full rounded-lg border border-black/15 px-3 py-1.5" /></label><ReasonField /></ActionForm>
              <ActionForm title="Enable, mode, priority" action={configure}><Hidden name="provider" value={p.key} /><label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={p.enabled} /> Enabled</label><Select label="Mode" name="mode" options={["test", "live"]} defaultValue={p.mode} /><Field label="Priority" name="priority" type="number" defaultValue={p.priority} min={1} max={9} /><ReasonField /></ActionForm></div>}
            {test && <div className="mt-2 flex gap-2"><Form action={testConnection}><Hidden name="provider" value={p.key} /><Submit>Test connection</Submit></Form><Form action={verifyWebhook}><Hidden name="provider" value={p.key} /><Submit>Verify webhook</Submit></Form></div>}
          </Card>
        ))}
      </div>
      <Card title="Routing" className="mt-4"><p className="mb-2 text-sm">Rule 1: students in <b>{routing?.countries.join(", ")}</b> are offered, in order: <b>{routing?.providers.join(" → ")}</b>. Disabled providers are skipped (fallback to the next). Everyone else: {rt.billing.routing()[1]?.providers.join(", ")}.</p>
        {edit && <ActionForm title="Edit rule 1" action={saveRouting}><Field label="Countries (comma separated)" name="countries" defaultValue={routing?.countries.join(",")} help="ISO codes from Admin > Countries, for example NG,GH. * means everywhere." /><Field label="Providers in order" name="providers" defaultValue={routing?.providers.join(",")} /><ReasonField /></ActionForm>}</Card>
    </>
  );
}
