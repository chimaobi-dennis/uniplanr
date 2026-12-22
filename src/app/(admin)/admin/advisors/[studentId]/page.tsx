import { connection } from "next/server";
import { notFound } from "next/navigation";
import { guardPage, getAdminRuntime, canRole } from "@/modules/admin";
import { ActionForm, Badge, Card, Field, Hidden, Notice, PageHeader, ReasonField, Select, Table, Td, TextArea, statusTone, when, type SP } from "../../../_ui";
import { addPlanNote, reply, reviewDoc, revealPortal, setMilestone } from "../actions";

export default async function AdvisorStudent({ params, searchParams }: { params: Promise<{ studentId: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const { studentId } = await params;
  // Resource-scoped: an advisor not assigned to this student is refused (and the refusal is audited).
  const ctx = await guardPage("advisor.read_assigned", { type: "student", id: studentId });
  const rt = getAdminRuntime();
  const student = await rt.advisors.studentSummary(studentId).catch(() => null); if (!student) notFound();
  await rt.advisors.markThreadRead(ctx, studentId);
  const [thread, docs, portal, notes] = await Promise.all([rt.advisors.thread(studentId), rt.advisors.docs(studentId), rt.advisors.portalInfo(studentId), rt.advisors.planNotes(studentId)]);
  const docsAvailable = rt.advisors.docsAvailable();
  const canReveal = canRole(ctx.actor.roles, "advisor.portal_access.reveal");
  return (
    <>
      <PageHeader title={student.name} desc={`${student.country} · ${student.intake} · profile ${student.profileCompleteness}%`} />
      <Notice sp={await searchParams as { ok?: string; error?: string }} />
      <div className="grid gap-4 min-[1100px]:grid-cols-2">
        <Card title="Thread">
          <ul className="mb-3 space-y-2">{thread.map((m) => <li key={m.id} className={`rounded-lg p-2 ${m.from === "advisor" ? "bg-sky-50" : "bg-black/[0.04]"}`}><div className="text-xs text-muted">{m.from} · {when(m.at)} · {m.readAt ? `read ${when(m.readAt)}` : "unread"}</div>{m.body}</li>)}</ul>
          <ActionForm title="Reply" action={reply}><Hidden name="studentId" value={studentId} /><TextArea label="Message (in-app + email)" name="body" required rows={3} /></ActionForm>
        </Card>
        <Card title="Document review">{!docsAvailable && <p className="mb-2 text-sm text-muted">Document review is not connected to the documents module on this deployment, so no documents are listed.</p>}<Table head={["Document", "State", "Updated", ""]} empty={docs.length ? undefined : "No shared documents."}>
          {docs.map((d) => <tr key={d.id}><Td>{d.name}<div className="text-xs text-muted">v{d.version}{d.reason ? ` · ${d.reason}` : ""}</div></Td><Td><Badge tone={statusTone(d.state)}>{d.state.replace("_", " ")}</Badge></Td><Td>{when(d.updatedAt)}</Td>
            <Td><ActionForm title="Set state" action={reviewDoc}><Hidden name="studentId" value={studentId} /><Hidden name="docId" value={d.id} /><Select label="State" name="state" options={["in_review", "verified", "needs_changes"]} defaultValue={d.state} /><Field label="Reason (required for needs changes)" name="reason" /><Field label="Comment" name="comment" /></ActionForm></Td></tr>)}
        </Table></Card>
        <Card title="Notes into the plan">
          <ul className="mb-3 space-y-2">{notes.map((n) => <li key={n.id} className="rounded-lg bg-black/[0.04] p-2"><div className="text-xs text-muted">{n.authorId} · {when(n.at)}</div>{n.body}</li>)}</ul>
          <ActionForm title="Add note" action={addPlanNote}><Hidden name="studentId" value={studentId} /><TextArea label="Note" name="body" required rows={3} /></ActionForm>
          <div className="mt-3"><ActionForm title="Set milestone" action={setMilestone}><Hidden name="studentId" value={studentId} /><Select label="Milestone" name="milestone" options={["intake", "documents", "applications", "decisions", "visa"]} /></ActionForm></div>
        </Card>
        <Card title="Shared portal access">
          {!portal || portal.revoked ? <p className="text-sm text-muted">The student has not shared portal access (or it was revoked or deleted).</p> : (
            <><p className="mb-2 text-sm">Shared {when(portal.sharedAt)} · expires {when(portal.expiresAt)}. Revealing needs a reason, is audited, and notifies the student. Never submit anything in the portal without the student&apos;s recorded confirmation.</p>
              {canReveal ? <ActionForm title="Reveal login" danger action={revealPortal}><Hidden name="studentId" value={studentId} /><ReasonField /></ActionForm> : <p className="text-sm text-muted">Only the assigned advisor can reveal this.</p>}
              <ul className="mt-2 text-xs text-muted">{portal.history.map((h, i) => <li key={i}>{when(h.at)} · {h.event}</li>)}</ul></>
          )}
        </Card>
      </div>
    </>
  );
}
