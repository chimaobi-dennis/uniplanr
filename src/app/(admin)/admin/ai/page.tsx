import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import Link from "next/link";
import { guardPage, getAdminRuntime, canRole, aiConsole } from "@/modules/admin";
import { TaskKeys } from "@/contracts";
import { TabLink } from "../../_ui/tab-link";
import { ActionForm, Badge, Card, Field, Hidden, Notice, PageHeader, ReasonField, Select, Stat, Submit, Table, Td, statusTone, usd, when, one, type SP } from "../../_ui";
import { addModel, clearProviderKey, draftRoute, killSwitch, promoteRoute, rollbackRoute, setModelStatus, setProviderKey, testModel, testProvider } from "./actions";

const TABS = ["models", "routes", "spend", "health", "providers", "settings"] as const;
const perM = (micro: number) => `$${(micro / 1e6).toFixed(2)}/M`;

export default async function AiPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("ai.read");
  const sp = await searchParams;
  const tab = (TABS as readonly string[]).includes(one(sp.tab) ?? "") ? one(sp.tab)! : "models";
  const ai = aiConsole(getAdminRuntime());
  const can = (p: Parameters<typeof canRole>[1]) => canRole(ctx.actor.roles, p);
  // Independent reads run together: one round trip of waiting instead of ten in a row.
  const [models, settings, total, routes, health, providers, spendTask, spendModel, spendPlan, drafts] = await Promise.all([
    ai.models(), ai.settings(), ai.totalSpend(), ai.routes(), ai.health(), ai.providers(), ai.spend("task"), ai.spend("model"), ai.spend("plan"), ai.drafts(),
  ]);
  const name = (id: string) => models.find((m) => m.id === id)?.displayName ?? id;
  const spendBy = { task: spendTask, model: spendModel, plan: spendPlan };
  return (
    <>
      <PageHeader title="AI console" desc="Models, routes and prices are data. A model must pass a test before it can be activated; routes can be rolled back without a deploy." />
      <Notice sp={sp as { ok?: string; error?: string }} />
      {settings.globalKillSwitch && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 font-medium text-red-800">AI is OFF: chat serves templates and knowledge only.</p>}
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Stat label="Spend this month" value={usd(total)} hint={`${settings.monthlyBudgetMicroUsd > 0 ? Math.round((total / settings.monthlyBudgetMicroUsd) * 100) : 0}% of ${usd(settings.monthlyBudgetMicroUsd)} (alert at ${settings.budgetAlertPct}%)`} />
        <Stat label="Active models" value={models.filter((m) => m.status === "active").length} />
        <Stat label="Active routes" value={routes.length} />
      </div>
      <nav className="mb-4 flex gap-1 border-b border-black/10" aria-label="AI sections">
        {TABS.map((t) => <TabLink key={t} href={`/admin/ai?tab=${t}`} current={tab === t}>{t}</TabLink>)}
      </nav>
      {tab === "models" && (
        <Table head={["Model", "Provider", "Price in/out", "Capabilities", "Tested", "Status", ""]}>
          {models.map((m) => (
            <tr key={m.id}>
              <Td>{m.displayName}<div className="text-xs text-muted">{m.providerModelId}</div></Td><Td>{m.provider}</Td>
              <Td>{perM(m.inPerMTokMicroUsd)} / {perM(m.outPerMTokMicroUsd)}</Td>
              <Td>{[m.tools && "tools", m.structuredOutput && "json", m.vision && "vision"].filter(Boolean).join(", ")}</Td>
              <Td>{Object.entries(m.tested).map(([t, v]) => `${t} ${Math.round(v!.passRate * 100)}%`).join(", ") || "—"}</Td>
              <Td><Badge tone={statusTone(m.status)}>{m.status}</Badge></Td>
              <Td>{can("ai.models.edit") && (
                <div className="grid gap-1">
                  <ActionForm title="Test" action={testModel}><Hidden name="modelId" value={m.id} /><Select label="Task" name="task" options={TaskKeys} /></ActionForm>
                  <ActionForm title="Set status" action={setModelStatus}><Hidden name="modelId" value={m.id} /><Select label="Status" name="status" options={["draft", "active", "disabled", "deprecated"]} defaultValue={m.status} /></ActionForm>
                </div>
              )}</Td>
            </tr>
          ))}
        </Table>
      )}
      {tab === "models" && can("ai.models.edit") && ai.addModel && (
        <div className="mt-4 max-w-xl"><ActionForm title="Register a model" action={addModel}>
          <Select label="Provider" name="providerKey" options={providers.map((p) => p.key)} />
          <Field label="Provider model id (as the vendor names it)" name="providerModelId" required />
          <Field label="Display name" name="displayName" required />
          <Field label="Input price (USD per million tokens)" name="inUsd" required inputMode="decimal" placeholder="e.g. 0.10" help="Type dollars as the vendor shows them: 0.10 means $0.10 per million tokens (stored as 100000 micro-USD)." />
          <Field label="Output price (USD per million tokens)" name="outUsd" required inputMode="decimal" placeholder="e.g. 0.50" help="Same: 0.50 means $0.50 per million tokens (stored as 500000 micro-USD)." />
          <fieldset className="text-sm">
            <legend className="font-medium">What the model can do</legend>
            <p className="text-xs text-muted">A task only uses a model that has what it needs: the main chat needs tool calls. Register a model again with the same id to change these.</p>
            <label className="mt-1 flex items-center gap-2"><input type="checkbox" name="tools" defaultChecked /> Tool calls</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="structuredOutput" defaultChecked /> Structured (JSON) output</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="vision" /> Reads images</label>
          </fieldset>
          <ReasonField />
        </ActionForm></div>
      )}
      {tab === "routes" && (
        <div className="grid gap-4">
          <Table head={["Task", "Version", "Primary", "Fallbacks", "Plan overrides", "Canary", "Updated", ""]}>
            {routes.map((r) => (
              <tr key={r.id}>
                <Td>{r.task}</Td><Td>v{r.version}</Td><Td>{name(r.primaryModelId)}</Td><Td>{r.fallbackModelIds.map(name).join(" → ") || "—"}</Td>
                <Td>{Object.entries(r.planOverrides).map(([p, m]) => `${p}: ${name(m!)}`).join(", ") || "—"}</Td><Td>{r.canaryPercent}%</Td><Td>{when(r.updatedAt)}</Td>
                <Td>{can("ai.routes.activate") && <Form action={rollbackRoute}><Hidden name="task" value={r.task} /><Submit>Rollback</Submit></Form>}</Td>
              </tr>
            ))}
          </Table>
          {can("ai.routes.edit") && (
            <ActionForm title="Draft a new route version" action={draftRoute}>
              <Select label="Task" name="task" options={TaskKeys} />
              <Select label="Primary model" name="primaryModelId" options={models.map((m) => ({ value: m.id, label: m.displayName }))} />
              <Field label="Fallback model ids (comma separated, in order)" name="fallbackModelIds" />
              <Field label="Canary %" name="canaryPercent" type="number" defaultValue={0} min={0} max={100} />
            </ActionForm>
          )}
          {can("ai.routes.activate") && (
            <Card title="Drafts awaiting activation">
              {drafts.length === 0 && <p className="text-sm text-muted">None. Activation needs an active primary model that passed a test for the task.</p>}
              {drafts.map((r) => (
                <Form key={r.id} action={promoteRoute} className="flex items-center gap-3 py-1"><Hidden name="routeId" value={r.id} /><span>{r.task} v{r.version} → {name(r.primaryModelId)}</span><label className="flex items-center gap-1 text-xs"><input type="checkbox" name="force" /> without a passing test</label><input name="reason" placeholder="Reason (only if skipping the test)" className="rounded border px-2 py-1 text-xs" aria-label="Reason for skipping the test" /><Submit>Activate</Submit></Form>
              ))}
            </Card>
          )}
        </div>
      )}
      {tab === "spend" && (
        <div className="grid gap-4 min-[1100px]:grid-cols-3">
          {(["task", "model", "plan"] as const).map((g) => (
            <Card key={g} title={`By ${g}`}><Table head={[g, "Cost", "Calls"]}>{spendBy[g as "task" | "model" | "plan"].map((r) => <tr key={r.key}><Td>{r.key}</Td><Td>{usd(r.costMicroUsd)}</Td><Td>{r.calls}</Td></tr>)}</Table></Card>
          ))}
        </div>
      )}
      {tab === "health" && (
        <Table head={["Model", "Calls", "Error rate", "p95", "Circuit"]}>
          {health.map((h) => <tr key={h.modelId}><Td>{name(h.modelId)}</Td><Td>{h.calls}</Td><Td><Badge tone={h.errorRatePct > 5 ? "red" : "green"}>{h.errorRatePct}%</Badge></Td><Td>{h.p95Ms} ms</Td><Td>{h.breaker}</Td></tr>)}
        </Table>
      )}
      {tab === "providers" && (
        <>
          <p className="mb-3 max-w-2xl text-sm text-muted">Keys are write-only: stored encrypted, never shown again (only the last 4 characters). A key in the server environment wins over one pasted here. A new key works on the next request, with no restart.</p>
          <Table head={["Provider", "Key", "Last test", "Set or replace key", ""]}>
            {providers.map((p) => (
              <tr key={p.id}><Td>{p.name}</Td>
                <Td><Badge tone={p.keyStatus === "missing" ? "red" : "green"}>{p.keyStatus === "env" ? "from environment" : p.keyStatus === "set" ? "set" : "not set"}</Badge>{p.last4 ? <span className="ml-2 font-mono text-xs">…{p.last4}</span> : null}</Td>
                <Td>{p.lastTestAt ? `${when(p.lastTestAt)} ${p.lastTestOk ? "ok" : "failed"}` : "never"}</Td>
                <Td>{can("ai.providers.edit") && (
                  <Form action={setProviderKey} className="flex items-center gap-2"><Hidden name="id" value={p.id} />
                    <input type="password" name="key" required minLength={8} autoComplete="off" spellCheck={false} placeholder="Paste API key" aria-label={`${p.name} API key`} className="w-56 rounded border border-ink/20 px-2 py-1 font-mono text-xs" />
                    <Submit>Save key</Submit></Form>)}</Td>
                <Td><div className="flex gap-2">
                  {can("ai.providers.edit") && <Form action={testProvider}><Hidden name="id" value={p.id} /><Submit>Test connection</Submit></Form>}
                  {can("ai.providers.edit") && p.keyStatus === "set" && <Form action={clearProviderKey}><Hidden name="id" value={p.id} /><Submit>Remove key</Submit></Form>}
                </div></Td></tr>
            ))}
          </Table>
        </>
      )}
      {tab === "settings" && can("ai.killswitch") && (
        <div className="grid max-w-xl gap-3">
          <ActionForm title={settings.globalKillSwitch ? "Turn AI back on" : "Global kill switch: AI off, templates only"} danger action={killSwitch}>
            <Hidden name="scope" value="global" />
            <label className="flex items-center gap-2"><input type="checkbox" name="on" defaultChecked={settings.globalKillSwitch} /> Kill switch on (AI off). {settings.globalKillSwitch ? "Untick and submit to turn AI back on." : "Tick and submit to switch AI off."}</label>
            <ReasonField />
          </ActionForm>
          <ActionForm title="Disable or re-enable one model" danger action={killSwitch}>
            <Hidden name="scope" value="model" />
            <Select label="Model" name="modelId" options={models.map((m) => ({ value: m.id, label: `${m.displayName} (${m.status})` }))} />
            <label className="flex items-center gap-2"><input type="checkbox" name="on" defaultChecked /> Disable (untick to re-enable)</label>
            <ReasonField />
          </ActionForm>
        </div>
      )}
    </>
  );
}
