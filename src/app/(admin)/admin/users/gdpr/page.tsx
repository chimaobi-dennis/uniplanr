import { connection } from "next/server";
import { guardPage, getAdminRuntime, canRole } from "@/modules/admin";
import { ActionForm, Badge, Hidden, Notice, PageHeader, ReasonField, Table, Td, statusTone, when, type SP } from "../../../_ui";
import { gdprAdvance } from "../actions";

export default async function GdprPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("users.gdpr.read");
  const rows = await getAdminRuntime().users.gdprQueue();
  return (
    <>
      <PageHeader title="Data requests" desc="Exports and deletions. Deletions need two different people to confirm." />
      <Notice sp={await searchParams as { ok?: string }} />
      <Table head={["Request", "User", "Kind", "Status", "Requested", "Due", ""]} empty={rows.length ? undefined : "Nothing queued."}>
        {rows.map((r) => <tr key={r.id}><Td>{r.id}</Td><Td>{r.userId}</Td><Td>{r.kind}</Td><Td><Badge tone={statusTone(r.status)}>{r.status}</Badge></Td><Td>{when(r.requestedAt)}</Td><Td>{when(r.dueBy)}</Td>
          <Td>{r.status !== "done" && canRole(ctx.actor.roles, "users.gdpr.execute") && <ActionForm title={r.kind === "delete" ? (r.status === "queued" ? "Confirm (1 of 2)" : "Confirm (2 of 2)") : "Run export"} danger={r.kind === "delete"} action={gdprAdvance}><Hidden name="requestId" value={r.id} /><ReasonField /></ActionForm>}</Td></tr>)}
      </Table>
    </>
  );
}
