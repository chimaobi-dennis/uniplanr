import { connection } from "next/server";
import Link from "next/link";
import { guardPage, getAdminRuntime, canRole, type UserFilter } from "@/modules/admin";
import { Badge, Field, LinkButton, PageHeader, Select, Submit, Table, Td, statusTone, when, one, type SP } from "../../_ui";

const PLANS = ["free", "pro", "premium"], STATUS = ["active", "suspended", "pending_invite"];
export default async function UsersPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("users.read");
  const sp = await searchParams;
  const f: UserFilter = {
    q: one(sp.q) || undefined, plan: (one(sp.plan) || undefined) as UserFilter["plan"], status: (one(sp.status) || undefined) as UserFilter["status"],
    country: one(sp.country) || undefined, intake: one(sp.intake) || undefined, advisorId: one(sp.advisor) || undefined,
    minCompleteness: one(sp.min) ? Number(one(sp.min)) : undefined,
  };
  const page = await getAdminRuntime().users.list(f, one(sp.cursor));
  const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (k !== "cursor" && one(v) ? [[k, one(v)!]] : [])));
  const pii = canRole(ctx.actor.roles, "users.read_pii");
  return (
    <>
      <PageHeader title="Users" desc={`${page.total} matching · loaded in ${page.tookMs} ms (server-paginated).`}
        actions={<>{canRole(ctx.actor.roles, "users.export") && <LinkButton href={`/admin/users/export?${qs}`}>Export</LinkButton>}{canRole(ctx.actor.roles, "users.bulk_message") && <LinkButton href="/admin/users/segments">Segment message</LinkButton>}<LinkButton href="/admin/users/gdpr">GDPR queue</LinkButton></>} />
      <form className="mb-4 grid grid-cols-2 items-end gap-3 rounded-xl border border-black/10 bg-white p-3 min-[1100px]:grid-cols-6" method="get">
        <Field label="Search" name="q" defaultValue={f.q} placeholder="name, email, id" />
        <Select label="Plan" name="plan" options={PLANS} defaultValue={f.plan} allowEmpty="Any" />
        <Select label="Status" name="status" options={STATUS} defaultValue={f.status} allowEmpty="Any" />
        <Field label="Country" name="country" defaultValue={f.country} placeholder="NG" />
        <Field label="Min profile %" name="min" type="number" defaultValue={f.minCompleteness} min={0} max={100} />
        <div><Submit>Filter</Submit></div>
      </form>
      <Table head={["Name", "Email", "Plan", "Status", "Country", "Profile", "Last active"]} empty={page.items.length ? undefined : "No users match."}>
        {page.items.map((u) => (
          <tr key={u.id} className="hover:bg-black/[0.02]">
            <Td><Link className="font-medium underline-offset-2 hover:underline" href={`/admin/users/${u.id}`}>{u.name}</Link></Td>
            <Td>{pii ? u.email : u.email.replace(/^(.).*(@.*)$/, "$1***$2")}</Td><Td><Badge tone={u.plan === "free" ? "gray" : "blue"}>{u.plan}</Badge></Td>
            <Td><Badge tone={statusTone(u.status)}>{u.status}</Badge></Td><Td>{u.country}</Td><Td>{u.profileCompleteness}%</Td><Td>{when(u.lastActiveAt)}</Td>
          </tr>
        ))}
      </Table>
      {page.nextCursor && <p className="mt-3"><LinkButton href={`/admin/users?${qs}${qs.size ? "&" : ""}cursor=${page.nextCursor}`}>Next page</LinkButton></p>}
    </>
  );
}
