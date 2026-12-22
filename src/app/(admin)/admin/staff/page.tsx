import { connection } from "next/server";
import Link from "next/link";
import { guardPage, getAdminRuntime, type AdminUser } from "@/modules/admin";
import { ActionForm, Badge, Card, Field, Hidden, Notice, PageHeader, ReasonField, Select, Table, Td, statusTone, when, type SP } from "../../_ui";
import { changeStaffRole, inviteStaff } from "./actions";
import { ASSIGNABLE_ROLES } from "./roles";

const STAFF = ["owner", "admin", "catalog_manager", "catalog_contributor", "content_editor", "support", "advisor"] as const;
const label = (r: string) => r.replaceAll("_", " ");
const PICK = ASSIGNABLE_ROLES.map((r) => ({ value: r, label: r === "student" ? "student (no staff access)" : label(r) }));

export default async function StaffPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("roles.assign");
  const rt = getAdminRuntime();
  const seen = new Map<string, AdminUser>();
  for (const role of STAFF) for (const u of (await rt.users.list({ role }, undefined, 100)).items) seen.set(u.id, u);
  const staff = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <PageHeader title="Staff and roles" desc="Only owners can invite staff or change roles. Every change needs a reason and is audited. Role changes sign the person out, so they apply on their next sign-in." />
      <Notice sp={await searchParams as { ok?: string; error?: string }} />
      <div className="grid gap-4">
        <Card title="Invite a staff member">
          <div className="max-w-xl"><ActionForm title="New staff invite" button="Send invite" action={inviteStaff}>
            <Field label="Email" name="email" type="email" required /><Field label="Name" name="name" required />
            <Select label="Role" name="role" options={PICK.filter((o) => o.value !== "student")} defaultValue="support" /><ReasonField />
          </ActionForm></div>
          <p className="mt-2 text-xs text-neutral-500">They get an email with a link to set a password, and must set up two-factor before they can use the console.</p>
        </Card>
        <Card title={`Staff (${staff.length})`}>
          <Table head={["Name", "Email", "Roles", "Status", "Last active", ""]} empty="No staff yet.">
            {staff.map((u) => (
              <tr key={u.id}>
                <Td><Link className="underline" href={`/admin/users/${u.id}`}>{u.name}</Link></Td><Td>{u.email}</Td>
                <Td>{u.roles.filter((r) => r !== "student").map((r) => <Badge key={r} tone={r === "owner" ? "red" : "blue"}>{label(r)}</Badge>)}</Td>
                <Td><Badge tone={statusTone(u.status)}>{u.status.replace("_", " ")}</Badge></Td><Td>{when(u.lastActiveAt)}</Td>
                <Td>{u.id === ctx.actor.userId || u.roles.includes("owner")
                  ? <span className="text-xs text-neutral-500">{u.id === ctx.actor.userId ? "You" : "Owner"}</span>
                  : <ActionForm title="Change role" button="Save role" action={changeStaffRole}><Hidden name="userId" value={u.id} />
                    <Select label="Role" name="role" options={PICK} defaultValue={u.roles.find((r) => r !== "student") ?? "student"} /><ReasonField /></ActionForm>}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
