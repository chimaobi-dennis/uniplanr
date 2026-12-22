import { adminRoute } from "@/modules/admin";
import { P } from "../_lib/permissions";
import { toCsv } from "../_lib/import";
import { listEditionViews } from "../_lib/repo";

export const GET = adminRoute(P.catalogRead, async (ctx, req) => {
  const format = new URL(req.url).searchParams.get("format") === "json" ? "json" : "csv";
  const rows = (await listEditionViews()).map((v) => ({ ...v.edition, programName: v.program.name, university: v.university.name }));
  await ctx.sensitiveRead("edition.export", { type: "edition_batch", id: `${format}:${rows.length}` });
  if (format === "json") return Response.json(rows.map((r) => r), { headers: { "content-disposition": "attachment; filename=editions.json" } });
  const csv = toCsv(rows as unknown as Record<string, unknown>[], ["id", "programCode", "programName", "university", "academicYear", "intakeTerm", "status", "reviewStatus", "deadlines.application.at", "deadlines.application.timeZone", "tuition.tuitionTotal.amountMinor", "tuition.tuitionTotal.currency"]);
  return new Response(csv, { headers: { "content-type": "text/csv", "content-disposition": "attachment; filename=editions.csv" } });
});
