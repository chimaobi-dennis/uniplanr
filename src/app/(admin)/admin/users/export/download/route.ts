import { adminRoute, getAdminRuntime, type ExportFormat, type UserFilter } from "@/modules/admin";

/** GET /users/export/download?format=csv&columns=a,b&plan=…  Needs users.export; redacted by the caller's PII permission. */
export const GET = adminRoute("users.export", async (ctx, req) => {
  const u = new URL(req.url); const g = (k: string) => u.searchParams.get(k) || undefined;
  const format = (["csv", "xlsx", "pdf"].includes(g("format") ?? "") ? g("format") : "csv") as ExportFormat;
  const filter: UserFilter = { q: g("q"), plan: g("plan") as UserFilter["plan"], status: g("status") as UserFilter["status"], country: g("country"), intake: g("intake") };
  const res = await getAdminRuntime().users.export(ctx, { filter, columns: u.searchParams.getAll("col").length ? u.searchParams.getAll("col") : (g("columns") ?? "id,name,plan,status,country").split(","), format });
  const body = res.encoding === "base64" ? Buffer.from(res.body, "base64") : res.body;
  return new Response(body, { headers: { "content-type": res.mime, "content-disposition": `attachment; filename="${res.filename}"`, "cache-control": "no-store" } });
});
