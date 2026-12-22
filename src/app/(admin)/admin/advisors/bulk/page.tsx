import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import { guardPage, getAdminRuntime } from "@/modules/admin";
import { Badge, Card, Notice, PageHeader, ReasonField, Select, Table, Td, one, type SP } from "../../../_ui";
import { bulkAssign } from "../actions";
import { SubmitButton } from "@/components/ui/submit-button";

/** Bulk advisor assignment: pick students (plan / unassigned filter), preview with dry-run, then apply. */
export default async function BulkAssignPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  await guardPage("advisor.assign");
  const sp = await searchParams;
  const rt = getAdminRuntime();
  const advisors = await rt.advisors.advisors();
  const only = one(sp.only) ?? "unassigned";
  const candidates = (only === "unassigned" ? await rt.advisors.unassignedPremium() : (await rt.users.list({ plan: "premium" }, undefined, 100)).items).slice(0, 100);
  return (
    <>
      <PageHeader title="Bulk assign advisors" desc="Select students, preview the result (dry run), then apply. Reassigning revokes any shared portal access." />
      <Notice sp={sp as { ok?: string; error?: string }} />
      <Card title={`Premium students (${candidates.length})`}>
        <Form action={bulkAssign} className="space-y-3">
          <Table head={["", "Student", "Plan", "Advisor"]} empty={candidates.length ? undefined : "Nothing to assign."}>
            {candidates.map((u) => <tr key={u.id}><Td><input type="checkbox" name="studentIds" value={u.id} aria-label={`Select ${u.name}`} /></Td><Td>{u.name}</Td><Td><Badge tone="blue">{u.plan}</Badge></Td><Td>{u.advisorId ?? "—"}</Td></tr>)}
          </Table>
          <div className="grid max-w-xl gap-3 sm:grid-cols-2">
            <Select label="Advisor" name="advisorId" options={[{ value: "auto", label: "Auto (least loaded each time)" }, ...advisors.map((a) => ({ value: a.id, label: a.name }))]} />
            <Select label="Mode" name="mode" options={[{ value: "preview", label: "Preview only (dry run)" }, { value: "apply", label: "Apply" }]} />
          </div>
          <ReasonField />
          <SubmitButton className="rounded-lg bg-ink px-3 py-2 text-white">Run</SubmitButton>
        </Form>
        <p className="mt-3 text-sm text-muted">Filter: <a className="underline" href="?only=unassigned">unassigned</a> · <a className="underline" href="?only=all">all premium</a></p>
      </Card>
    </>
  );
}
