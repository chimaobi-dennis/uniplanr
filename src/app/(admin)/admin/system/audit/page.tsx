import { connection } from "next/server";
import { guardPage, getAdminRuntime } from "@/modules/admin";
import { Badge, Field, PageHeader, Submit, Table, Td, when, one, type SP } from "../../../_ui";

export default async function AuditPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  await guardPage("audit.read"); // viewing the audit log is itself recorded
  const sp = await searchParams;
  const rt = getAdminRuntime();
  const rows = await rt.audit.list({ actorId: one(sp.actor) || undefined, action: one(sp.action) || undefined, targetId: one(sp.target) || undefined, limit: 200 });
  const intact = await rt.audit.verify();
  return (
    <>
      <PageHeader title="Audit log" desc="Append-only and hash-chained: no screen or API can edit or delete an entry." actions={<Badge tone={intact ? "green" : "red"}>{intact ? "chain intact" : "CHAIN BROKEN"}</Badge>} />
      <form className="mb-4 flex items-end gap-3" method="get"><Field label="Actor id" name="actor" defaultValue={one(sp.actor)} /><Field label="Action" name="action" defaultValue={one(sp.action)} /><Field label="Target id" name="target" defaultValue={one(sp.target)} /><Submit>Filter</Submit></form>
      <Table head={["When", "Actor", "Action", "Target", "Change", "Reason", "IP", "Kind"]} empty={rows.length ? undefined : "No entries yet."}>
        {rows.map((a) => <tr key={a.id}><Td>{when(a.at)}</Td><Td>{a.actorId}</Td><Td>{a.action}</Td><Td>{a.target.type}:{a.target.id}</Td>
          <Td className="max-w-xs"><details><summary className="cursor-pointer text-xs">before / after</summary><pre className="whitespace-pre-wrap text-xs">{JSON.stringify({ before: a.before, after: a.after }, null, 1)}</pre></details></Td><Td>{a.reason}</Td><Td>{a.ip}</Td><Td><Badge tone={a.kind === "denied" ? "red" : a.kind === "sensitive_read" ? "amber" : "gray"}>{a.kind}</Badge></Td></tr>)}
      </Table>
    </>
  );
}
