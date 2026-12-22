import { microToUsd, minorToMajor } from "@/lib/money-input";
import { connection } from "next/server";
import { guardPage, getAdminRuntime, canRole, billingReads } from "@/modules/admin";
import { ActionForm, Badge, Card, Field, Notice, PageHeader, ReasonField, Table, Td, money, usd, when, type SP } from "../../_ui";
import { saveCoupon, updatePlan } from "./actions";

export default async function PlansPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("plans.read");
  const rt = getAdminRuntime();
  const plans = await billingReads(rt).plans();
  const edit = canRole(ctx.actor.roles, "plans.edit"), cedit = canRole(ctx.actor.roles, "coupons.edit");
  return (
    <>
      <PageHeader title="Plans and coupons" desc="Prices and limits are data. Changes apply to new periods; every change needs a reason." />
      <Notice sp={await searchParams as { ok?: string; error?: string }} />
      <div className="grid gap-4">
        {plans.map((p) => (
          <Card key={p.key} title={`${p.name} (${p.key})`}>
            <p className="mb-2 text-sm">{money(p.monthlyMinor, p.currency)}/mo · {money(p.seasonMinor, p.currency)} season pass · docs {p.documentsPerPeriod ?? "fair-use"} · AI {usd(p.aiBudgetMicroUsd)} · SMS cap {p.smsMonthlyCap} · price ids: {Object.entries(p.providerPriceIds).map(([k, v]) => `${k}=${v}`).join(", ") || "none"}</p>
            {edit && <ActionForm title="Edit" action={updatePlan}><input type="hidden" name="key" value={p.key} />
              <div className="grid grid-cols-3 gap-3"><Field label={`Monthly price (${p.currency})`} name="monthlyMinor" inputMode="decimal" placeholder="e.g. 9.99" help="Plain amount, for example 9.99." defaultValue={minorToMajor(p.monthlyMinor)} /><Field label={`Season pass price (${p.currency})`} name="seasonMinor" inputMode="decimal" placeholder="e.g. 49.00" help="Plain amount, for example 49.00." defaultValue={minorToMajor(p.seasonMinor)} /><Field label="Documents/period (blank = fair-use)" name="documentsPerPeriod" defaultValue={p.documentsPerPeriod ?? ""} /><Field label="AI budget per user (USD)" name="aiBudgetMicroUsd" inputMode="decimal" placeholder="e.g. 2.50" help="Dollars, for example 2.50." defaultValue={microToUsd(p.aiBudgetMicroUsd)} /><Field label="SMS monthly cap" name="smsMonthlyCap" type="number" defaultValue={p.smsMonthlyCap} /></div><ReasonField /></ActionForm>}
          </Card>
        ))}
        <Card title="Coupons"><Table head={["Code", "Off", "Used", "Cap", "Expires", "Plans", "Status"]}>
          {(await rt.billing.coupons()).map((c) => <tr key={c.code}><Td>{c.code}</Td><Td>{c.percentOff}%</Td><Td>{c.redeemed}</Td><Td>{c.maxRedemptions ?? "∞"}</Td><Td>{when(c.expiresAt ?? undefined)}</Td><Td>{c.plans.join(", ")}</Td><Td><Badge tone={c.active ? "green" : "gray"}>{c.active ? "active" : "off"}</Badge></Td></tr>)}</Table>
          {cedit && <div className="mt-3 max-w-xl"><ActionForm title="New or update coupon" action={saveCoupon}><div className="grid grid-cols-2 gap-3"><Field label="Code" name="code" required /><Field label="Percent off" name="percentOff" type="number" min={1} max={100} required /><Field label="Max redemptions (blank = none)" name="maxRedemptions" /><Field label="Expires" name="expiresAt" type="date" /><Field label="Plans (comma separated)" name="plans" defaultValue="pro,premium" /><label className="flex items-center gap-2 pt-6"><input type="checkbox" name="active" defaultChecked /> Active</label></div></ActionForm></div>}
        </Card>
      </div>
    </>
  );
}
