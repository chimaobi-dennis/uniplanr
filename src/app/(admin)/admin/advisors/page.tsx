import { Form } from "@/components/ui/form";
import { connection } from "next/server";
import Link from "next/link";
import { guardPage, getAdminRuntime, canRole } from "@/modules/admin";
import { ActionForm, Badge, Card, Hidden, LinkButton, Notice, PageHeader, ReasonField, Select, Table, Td, when, type SP } from "../../_ui";
import { assignAdvisor } from "./actions";
import { SubmitButton } from "@/components/ui/submit-button";

export default async function AdvisorsPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("advisor.read_assigned");
  const rt = getAdminRuntime();
  const isManager = canRole(ctx.actor.roles, "advisor.assign");
  // Advisors only ever see their own assignments: the id comes from the session, never from the URL.
  const rows = await (isManager ? rt.advisors.all() : rt.advisors.assignedTo(ctx.actor.userId));
  const advisors = await rt.advisors.advisors();
  const [workload, unassigned] = isManager ? await Promise.all([rt.advisors.workload(), rt.advisors.unassignedPremium()]) : [[], []];
  const nowIso = new Date().toISOString();
  return (
    <>
      <PageHeader title={isManager ? "Advisor workspace" : "My students"} desc="Assigned students. SLA is 48 hours from a student message nobody has answered yet. Open a student for the plan, thread, documents and notes." actions={isManager ? <LinkButton href="/admin/advisors/bulk">Bulk assign</LinkButton> : undefined} />
      <Notice sp={await searchParams as { ok?: string; error?: string }} />
      {isManager && <div className="mb-4 grid gap-4 min-[1100px]:grid-cols-2">
        <Card title="Workload"><Table head={["Advisor", "Assigned", "Overdue SLA"]}>{workload.map((w) => <tr key={w.advisor.id}><Td>{w.advisor.name}</Td><Td>{w.assigned}</Td><Td>{w.overdue ? <Badge tone="red">{w.overdue}</Badge> : 0}</Td></tr>)}</Table></Card>
        <Card title={`Premium without an advisor (${unassigned.length})`}>
          {unassigned.slice(0, 5).map((u) => <Form key={u.id} action={assignAdvisor} className="flex items-end gap-2 py-1"><Hidden name="studentId" value={u.id} /><span className="w-40 truncate">{u.name}</span><Select label="" name="advisorId" options={[{ value: "auto", label: "Auto (least loaded)" }, ...advisors.map((a) => ({ value: a.id, label: a.name }))]} /><Hidden name="reason" value="assign unassigned premium student" /><SubmitButton className="rounded-lg bg-ink px-3 py-1.5 text-white">Assign</SubmitButton></Form>)}
        </Card></div>}
      <Table head={["Student", "Milestone", "Since", "SLA due", ...(isManager ? ["Advisor"] : [])]} empty={rows.length ? undefined : "No assigned students."}>
        {rows.map((r) => <tr key={r.studentId}><Td><Link className="font-medium hover:underline" href={`/admin/advisors/${r.studentId}`}>{r.student.name}</Link></Td><Td>{r.milestone}</Td><Td>{when(r.since)}</Td><Td>{r.slaDueAt ? <Badge tone={r.slaDueAt < nowIso ? "red" : "amber"}>{when(r.slaDueAt)}</Badge> : <Badge tone="green">answered</Badge>}</Td>{isManager && <Td>{r.advisorId}</Td>}</tr>)}
      </Table>
      {isManager && <div className="mt-4 max-w-md"><ActionForm title="Reassign a student" action={assignAdvisor}><Select label="Student id" name="studentId" options={rows.slice(0, 50).map((r) => r.studentId)} /><Select label="Advisor" name="advisorId" options={advisors.map((a) => ({ value: a.id, label: a.name }))} /><ReasonField /></ActionForm></div>}
    </>
  );
}
