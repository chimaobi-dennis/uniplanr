import { connection } from "next/server";
import { EXPORT_COLUMNS, guardPage, canRole } from "@/modules/admin";
import { Card, PageHeader, Select, Submit, one, type SP } from "../../../_ui";

export default async function ExportPage({ searchParams }: { searchParams: SP }) {
  await connection(); // staff-only, per request: never prerendered at build
  const ctx = await guardPage("users.export");
  const sp = await searchParams;
  const pii = canRole(ctx.actor.roles, "users.read_pii");
  return (
    <>
      <PageHeader title="Export users" desc={`Exports are logged. ${pii ? "" : "Your role sees redacted names and emails."} The current list filters carry over.`} />
      <Card><form action="/admin/users/export/download" method="get" className="grid max-w-xl gap-4">
        {(["q", "plan", "status", "country", "intake"] as const).map((k) => one(sp[k]) ? <input key={k} type="hidden" name={k} value={one(sp[k])} /> : null)}
        <fieldset className="grid grid-cols-2 gap-2"><legend className="mb-1 text-sm font-medium">Columns</legend>
          {EXPORT_COLUMNS.map((c) => <label key={c} className="flex items-center gap-2 text-sm"><input type="checkbox" name="col" value={c} defaultChecked={["id", "name", "plan", "status", "country"].includes(c)} /> {c}</label>)}
        </fieldset>
        <Select label="Format" name="format" options={["csv", "xlsx", "pdf"]} defaultValue="csv" />
        <Submit>Download</Submit>
      </form></Card>
    </>
  );
}
