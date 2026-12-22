import { connection } from "next/server";
import Link from "next/link";
import { authorize, getAdminRuntime, canRole, requireStaff } from "@/modules/admin";
import { Badge, Card, Hidden, PageHeader, Table, Td, one, when, type SP } from "../../../../_ui";
import { SubmitButton } from "@/components/ui/submit-button";

/**
 * Conversations and documents viewer. Staff must give a reason before any content is shown; the read is audited
 * (sensitive_read, with the reason) by the guard BEFORE content is fetched. Without a reason only the form shows.
 */
export default async function UserContentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const { id } = await params;
  const sp = await searchParams;
  const kind = one(sp.kind) === "documents" ? "documents" : "conversations";
  const permission = kind === "documents" ? "users.documents.read" : "users.conversations.read";
  const reason = (one(sp.reason) ?? "").trim();
  const rt = getAdminRuntime();
  const resource = { type: "user", id } as const;
  // With a reason: authorize() records the audited read before anything is fetched. Without one: role check only (no content, no audit row).
  const granted = reason.length >= 5 ? await authorize(permission, resource, { reason }) : null;
  const staff = granted ? null : await requireStaff();
  if (staff && !canRole(staff.actor.roles, permission)) await authorize(permission, resource, { view: true }); // records the denial and throws
  const roles = (granted ?? staff)!.actor.roles;
  const user = await Promise.resolve(rt.users.get(id)).catch(() => null);

  let conversations: { id: string; at: string; role: string; text: string }[] = [];
  let documents: { id: string; title: string; type: string; state: string }[] = [];
  let source = rt.advisors.source === "real" ? "advisor thread" : "demo data";
  if (granted && kind === "conversations") {
    const chat = rt.ext.chat;
    if (chat?.listConversations && chat.getTranscript) {
      source = "chat module";
      for (const c of await chat.listConversations(id)) for (const m of await chat.getTranscript(c.id)) conversations.push({ id: c.id, ...m });
    } else conversations = (await rt.advisors.thread(id)).map((m) => ({ id: m.id, at: m.at, role: m.from, text: m.body }));
  }
  if (granted && kind === "documents") {
    const docs = rt.ext.documents;
    const adv = user?.advisorId ?? undefined;
    if (docs?.advisorList && adv) {
      source = "documents module";
      documents = (await docs.advisorList(adv)).filter((d) => d.grant.studentId === id).map((d) => ({ id: d.grant.id, title: d.title, type: d.docType, state: d.review.state }));
    } else documents = (await rt.advisors.docs(id)).map((d) => ({ id: d.id, title: d.name, type: d.type, state: d.state }));
  }

  return (
    <>
      <PageHeader title={`${kind === "documents" ? "Documents" : "Conversations"}: ${user?.name ?? id}`} desc="Every view is recorded in the audit log with your reason. Contents are never copied into the log." />
      <nav className="mb-4 flex gap-3 text-sm">
        <Link href={`/admin/users/${id}`} className="text-muted hover:underline">← Back to user</Link>
        {canRole(roles, "users.conversations.read") && <Link href={`/admin/users/${id}/content?kind=conversations`} className="hover:underline">Conversations</Link>}
        {canRole(roles, "users.documents.read") && <Link href={`/admin/users/${id}/content?kind=documents`} className="hover:underline">Documents</Link>}
      </nav>
      {!granted && (
        <Card title="Reason required">
          <form className="flex max-w-lg items-end gap-2" method="get">
            <Hidden name="kind" value={kind} />
            <label className="block flex-1 text-sm"><span className="mb-1 block font-medium">Why do you need to view this? (audited)</span><input name="reason" required minLength={5} className="w-full rounded-lg border px-3 py-2" placeholder="e.g. support ticket 4521" /></label>
            <SubmitButton className="rounded-lg bg-ink px-3 py-2 text-white">View</SubmitButton>
          </form>
          {reason.length > 0 && reason.length < 5 && <p className="mt-2 text-sm text-red-700">A reason of at least 5 characters is required.</p>}
        </Card>
      )}
      {granted && kind === "conversations" && (
        <Card title={`Transcript (${source})`}>
          {conversations.length === 0 ? <p className="text-sm text-muted">No messages.</p> : <ul className="space-y-2 text-sm">{conversations.map((m, i) => <li key={`${m.id}-${i}`}><Badge tone="gray">{m.role}</Badge> <span className="text-muted">{when(m.at)}</span><p className="whitespace-pre-wrap">{m.text}</p></li>)}</ul>}
        </Card>
      )}
      {granted && kind === "documents" && (
        <Card title={`Documents (${source})`}>
          <Table head={["Title", "Type", "Review"]} empty={documents.length ? undefined : "No documents."}>
            {documents.map((d) => <tr key={d.id}><Td>{d.title}</Td><Td>{d.type}</Td><Td><Badge tone="gray">{d.state}</Badge></Td></tr>)}
          </Table>
        </Card>
      )}
    </>
  );
}
