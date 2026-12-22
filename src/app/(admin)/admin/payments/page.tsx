import { minorToMajor } from "@/lib/money-input";
import { connection } from "next/server";
import { guardPage, getAdminRuntime, canRole, billingReads } from "@/modules/admin";
import { ActionForm, Badge, Field, Hidden, LinkButton, Notice, PageHeader, ReasonField, Select, Submit, Table, Td, money, statusTone, when, one, type SP } from "../../_ui";
import { refund } from "./actions";

export default async function PaymentsPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("payments.read");
  const sp = await searchParams;
  const rows = await billingReads(getAdminRuntime()).payments({ status: (one(sp.status) || undefined) as never, provider: (one(sp.provider) || undefined) as never, q: one(sp.q) || undefined });
  const canRefund = canRole(ctx.actor.roles, "billing.refund");
  return (
    <>
      <PageHeader title="Payments" desc="Webhooks are the source of truth; a daily job reconciles provider records with orders." actions={canRole(ctx.actor.roles, "billing.providers.read") ? <LinkButton href="/admin/payments/providers">Provider settings</LinkButton> : undefined} />
      <Notice sp={sp as { ok?: string; error?: string }} />
      <form className="mb-4 flex items-end gap-3" method="get"><Field label="Search" name="q" defaultValue={one(sp.q)} placeholder="email or order id" /><Select label="Status" name="status" allowEmpty="Any" options={["pending", "paid", "failed", "refunded", "partially_refunded", "disputed"]} defaultValue={one(sp.status)} /><Select label="Provider" name="provider" allowEmpty="Any" options={["stripe", "paystack", "flutterwave", "remita"]} defaultValue={one(sp.provider)} /><Submit>Filter</Submit></form>
      <Table head={["Order", "User", "Plan", "Provider", "Status", "Amount", "Refunded", "Date", ""]} empty={rows.length ? undefined : "No payments."}>
        {rows.map((p) => <tr key={p.id}><Td>{p.id}</Td><Td>{p.userEmail}</Td><Td>{p.plan}</Td><Td>{p.provider}</Td><Td><Badge tone={statusTone(p.status)}>{p.status}</Badge></Td><Td>{money(p.amountMinor, p.currency)}</Td><Td>{p.refundedMinor ? money(p.refundedMinor, p.currency) : "—"}</Td><Td>{when(p.createdAt)}</Td>
          <Td>{canRefund && ["paid", "partially_refunded"].includes(p.status) && <ActionForm title="Refund" danger action={refund}><Hidden name="orderId" value={p.id} /><Field label="Refund amount" name="amountMinor" inputMode="decimal" placeholder="e.g. 25.00" help="Plain amount, for example 25.00. Defaults to the full remaining amount." defaultValue={minorToMajor(p.amountMinor - p.refundedMinor)} /><ReasonField /></ActionForm>}</Td></tr>)}
      </Table>
    </>
  );
}
