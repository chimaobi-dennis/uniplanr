import { connection } from "next/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { guardPage, getAdminRuntime, canRole } from "@/modules/admin";
import { ActionForm, Badge, Card, Field, Hidden, PageHeader, ReasonField, Select, Notice, Table, Td, TextArea, money, statusTone, when, one, type SP } from "../../../_ui";
import { changeStaffRole } from "../../staff/actions";
import { ASSIGNABLE_ROLES } from "../../staff/roles";
import { addNote, changePlan, forceLogout, grant, impersonate, mergeUsers, revokeGrant, sendOne, setStatus } from "../actions";

const TABS = ["profile", "billing", "notifications", "notes", "audit", "actions"] as const;


export default async function UserDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const { id } = await params; // a *target*; authority comes from the session in guardPage
  const sp = await searchParams;
  const ctx = await guardPage("users.read", { type: "user", id });
  const rt = getAdminRuntime();
  let d; try { d = await rt.users.detail(id); } catch { notFound(); }
  const tab = (TABS as readonly string[]).includes(one(sp.tab) ?? "") ? one(sp.tab)! : "profile";
  const can = (p: Parameters<typeof canRole>[1]) => canRole(ctx.actor.roles, p);
  const u = d.user;
  const pii = can("users.read_pii");
  if (tab === "audit") await ctx.sensitiveRead("users.audit.view", { type: "user", id });
  const audit = tab === "audit" ? await rt.audit.list({ targetType: "user", targetId: id, limit: 50 }) : [];
  return (
    <>
      <PageHeader title={u.name} desc={`${pii ? u.email : "email hidden for your role"} · ${u.id}`}
        actions={<><Badge tone={statusTone(u.status)}>{u.status}</Badge><Badge tone="blue">{u.plan}</Badge></>} />
      <Notice sp={sp as { ok?: string; error?: string }} />
      <nav className="mb-4 flex gap-1 border-b border-black/10" aria-label="User sections">
        {TABS.filter((t) => t !== "actions" || can("users.entitlements.edit") || can("users.suspend") || can("users.impersonate")).map((t) => <Link key={t} href={`/admin/users/${id}?tab=${t}`} aria-current={tab === t ? "page" : undefined} className={`px-3 py-2 capitalize ${tab === t ? "border-b-2 border-ink font-medium" : "text-muted"}`}>{t}</Link>)}
        {(can("users.conversations.read") || can("users.documents.read")) && <Link href={`/admin/users/${id}/content`} className="ml-auto px-3 py-2 text-muted hover:underline">Conversations and documents</Link>}
      </nav>
      {tab === "profile" && (
        <div className="grid gap-4 min-[1100px]:grid-cols-2">
          <Card title="Profile"><dl className="grid grid-cols-[9rem_1fr] gap-y-1.5">
            {[["Country", u.country], ["Nationality", u.nationality], ["Intake", u.intake], ["Profile complete", `${u.profileCompleteness}%`], ["Email verified", u.emailVerified ? "yes" : "no"], ["Phone verified", u.phoneVerified ? "yes" : "no"], ["Advisor", u.advisorId ?? "—"], ["Last active", when(u.lastActiveAt)], ["Joined", when(u.createdAt)]].map(([k, v]) => <><dt className="text-muted">{k}</dt><dd>{v}</dd></>)}
          </dl></Card>
          <Card title="Conversations and documents"><p className="text-sm text-muted">Transcripts and document contents are not shown here. Viewing them needs a stated reason and is logged; the student sees it in their own activity view.</p></Card>
        </div>
      )}
      {tab === "billing" && (
        <div className="grid gap-4">
          <Card title="Grants (plan time, document slots)"><Table head={["Kind", "Amount", "Reason", "By", "When", ""]} empty={d.grants.length ? undefined : "No grants."}>
            {d.grants.map((g) => <tr key={g.id}><Td>{g.kind}</Td><Td>{g.amount} {g.unit}</Td><Td>{g.reason}</Td><Td>{g.by}</Td><Td>{when(g.at)}</Td><Td>{g.revokedAt ? <Badge>revoked</Badge> : can("users.grants.create") && <ActionForm title="Revoke" danger action={revokeGrant}><Hidden name="userId" value={u.id} /><Hidden name="grantId" value={g.id} /><ReasonField /></ActionForm>}</Td></tr>)}
          </Table></Card>
          <Card title="Payments">{can("payments.read") ? <Table head={["Order", "Plan", "Provider", "Status", "Amount"]} empty={d.payments.length ? undefined : "No orders."}>{d.payments.map((p) => <tr key={p.id}><Td>{p.id}</Td><Td>{p.plan}</Td><Td>{p.provider}</Td><Td><Badge tone={statusTone(p.status)}>{p.status}</Badge></Td><Td>{money(p.amountMinor, p.currency)}</Td></tr>)}</Table> : <p className="text-sm text-muted">Your role cannot see payments.</p>}</Card>
        </div>
      )}
      {tab === "notifications" && <Card title="Notifications"><p className="text-sm text-muted">Sent, failed and preferences come from the notifications module (WS-K) via the email console adapter. Recent queue items for this address:</p>
        <Table head={["Template", "Channel", "Status", "When"]}>{rt.state.queue.filter((q) => q.to === u.email).map((q) => <tr key={q.id}><Td>{q.templateKey}</Td><Td>{q.channel}</Td><Td><Badge tone={statusTone(q.status)}>{q.status}</Badge></Td><Td>{when(q.at)}</Td></tr>)}</Table></Card>}
      {tab === "notes" && (
        <div className="grid gap-4"><Card title="Internal notes (never shown to the student)">
          {d.notes.length === 0 && <p className="text-sm text-muted">No notes yet.</p>}
          <ul className="space-y-2">{d.notes.map((n) => <li key={n.id} className="rounded-lg bg-black/[0.03] p-2"><div className="text-xs text-muted">{n.authorId} · {when(n.at)}</div>{n.body}</li>)}</ul></Card>
          {can("users.notes") && <ActionForm title="Add note" action={addNote}><Hidden name="userId" value={u.id} /><TextArea label="Note" name="body" required /></ActionForm>}
        </div>
      )}
      {tab === "audit" && <Card title="Audit trail for this user"><Table head={["When", "Actor", "Action", "Reason", "IP"]} empty={audit.length ? undefined : "No entries."}>{audit.map((a) => <tr key={a.id}><Td>{when(a.at)}</Td><Td>{a.actorId}</Td><Td>{a.action}</Td><Td>{a.reason}</Td><Td>{a.ip}</Td></tr>)}</Table></Card>}
      {tab === "actions" && (
        <div className="grid max-w-2xl gap-3">
          {can("users.entitlements.edit") && <ActionForm title="Change plan / entitlements" action={changePlan}><Hidden name="userId" value={u.id} /><Select label="Plan" name="plan" options={["free", "pro", "premium"]} defaultValue={u.plan} /><ReasonField /></ActionForm>}
          {can("users.grants.create") && <ActionForm title="Grant plan time or document slots" action={grant}><Hidden name="userId" value={u.id} /><Select label="Kind" name="kind" options={[{ value: "plan_time", label: "Plan time (days)" }, { value: "document_slots", label: "Document slots" }, { value: "ai_budget", label: "AI budget (micro-USD)" }]} /><Field label="Amount" name="amount" type="number" min={1} required /><ReasonField /></ActionForm>}
          {can("users.message") && <ActionForm title="Send 1:1 email" action={sendOne}><Hidden name="userId" value={u.id} /><Field label="Subject" name="subject" required /><TextArea label="Message" name="body" required /></ActionForm>}
          {can("users.suspend") && <ActionForm title={u.status === "suspended" ? "Reactivate" : "Suspend"} danger action={setStatus}><Hidden name="userId" value={u.id} /><Hidden name="status" value={u.status === "suspended" ? "active" : "suspended"} /><ReasonField /></ActionForm>}
          {can("roles.assign") && u.id !== ctx.actor.userId && !u.roles.includes("owner") && <ActionForm title="Change staff role" action={changeStaffRole}><Hidden name="userId" value={u.id} /><Hidden name="back" value="user" /><Select label="Role" name="role" options={ASSIGNABLE_ROLES} defaultValue={u.roles.find((r) => r !== "student") ?? "student"} /><ReasonField /></ActionForm>}
          {can("users.force_logout") && <ActionForm title="Force logout" action={forceLogout}><Hidden name="userId" value={u.id} /></ActionForm>}
          {can("users.merge") && <ActionForm title="Merge a duplicate into this account" danger action={mergeUsers}><Hidden name="userId" value={u.id} /><Field label="Duplicate account id (will be closed)" name="mergeId" required /><ReasonField /></ActionForm>}
          {can("users.impersonate") && !u.roles.includes("owner") && <ActionForm title="Impersonate (time-boxed, logged)" danger action={impersonate}><Hidden name="userId" value={u.id} /><Field label="Minutes (max 30)" name="minutes" type="number" defaultValue={15} min={1} max={30} /><ReasonField /><p className="text-xs text-muted">Payment actions are blocked while impersonating. The student sees this in their activity view.</p></ActionForm>}
        </div>
      )}
    </>
  );
}
