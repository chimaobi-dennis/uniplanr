"use server";
import { failure, type FormState } from "@/components/ui/form-state";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ScholarshipRequirementsSchema, type ScholarshipEdition } from "@/contracts";
import { adminAction } from "@/modules/admin";
import { P } from "../catalog/_lib/permissions";
import { runForm, str } from "../catalog/_lib/run";
import * as repo from "../catalog/_lib/repo";
import { buildSiLinks, diffSiLists, matchSiRows, selectForBulkLink, type SiRow } from "../catalog/_lib/scholarships";
import { parseCsv } from "../catalog/_lib/import";

const reason = z.string().optional();
const Save = z.object({
  id: z.string(), scholarshipId: z.string(), name: z.string().min(1), funder: z.string().min(1), kind: z.enum(["si", "university", "external"]), cycle: z.coerce.number().int(),
  applicationMode: z.enum(["separate_application", "automatic_with_admission", "nomination_by_university", "unknown"]),
  applyUrl: z.string().optional(), submissionAt: z.string().optional(), tz: z.string().default("Europe/Stockholm"), relation: z.enum(["fixed_date", "after_admission_offer", "with_admission_application", "unknown"]).default("unknown"),
  essay: z.string().optional(), docs: z.string().optional(), refCount: z.coerce.number().int().optional(), criteria: z.string().optional(),
  sourceUrl: z.string().url().optional().or(z.literal("")), sourceQuote: z.string().optional(), unknownFields: z.string().optional(), reason,
});
const saveAct = adminAction(P.scholarshipsEdit, { schema: Save, resource: (i) => ({ type: "scholarship_edition", id: i.id }) }, async (ctx, i) => {
  const prev = (await repo.getScholarshipAdmin(i.id))?.edition;
  const lines = (v?: string) => (v ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
  const src = i.sourceUrl ? { url: i.sourceUrl, quote: str(i.sourceQuote) } : undefined;
  const requirements = ScholarshipRequirementsSchema.parse({
    applicationMode: i.applicationMode, applyUrl: str(i.applyUrl),
    // essay prompts are verbatim: one per line "prompt | wordLimit"
    essayPrompts: lines(i.essay).map((l, k) => { const [prompt, w] = l.split("|").map((x) => x.trim()); return { id: `essay${k + 1}`, prompt, wordLimit: w ? Number(w) : undefined, source: src }; }),
    documents: lines(i.docs).map((l) => { const [type, w] = l.split("|").map((x) => x.trim()); return { type, required: true, wordLimit: w ? Number(w) : undefined, aiAssistance: "unspecified" }; }),
    references: i.refCount ? { count: i.refCount } : undefined,
    selectionCriteria: lines(i.criteria).map((c) => ({ criterion: c })),
    deadlines: { submission: i.submissionAt ? { at: new Date(i.submissionAt).toISOString(), timeZone: i.tz } : undefined, relationToAdmission: i.relation },
    unknownFields: (i.unknownFields ?? "").split(",").map((x) => x.trim()).filter(Boolean),
  });
  const ed: ScholarshipEdition = { id: i.id, scholarshipId: i.scholarshipId, cycle: i.cycle, requirements, sources: src ? [src] : (prev?.sources ?? []), reviewStatus: "draft", needsVerification: prev?.needsVerification ?? [] };
  const saved = await repo.saveScholarship({ id: i.scholarshipId, slug: i.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name: i.name, funder: i.funder, kind: i.kind }, ed, ctx.actor);
  await ctx.write(prev ? "scholarship.update" : "scholarship.create", { type: "scholarship_edition", id: i.id }, { before: prev?.requirements, after: saved.requirements }, i.reason);
  return saved;
});
export async function saveScholarship(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(saveAct, fd, `/admin/scholarships/${fd.get("id")}`); }

const Pub = z.object({ id: z.string(), reason });
const pubAct = adminAction(P.scholarshipsPublish, { schema: Pub, resource: (i) => ({ type: "scholarship_edition", id: i.id }) }, async (ctx, i) => {
  const e = await repo.publishScholarshipEdition(i.id, ctx.actor);
  await ctx.write("scholarship.publish", { type: "scholarship_edition", id: i.id }, { after: { reviewStatus: e.reviewStatus } }, i.reason);
  return e;
});
export async function publishScholarship(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(pubAct, fd, `/admin/scholarships/${fd.get("id")}`); }

// ───── SI cycle: upload -> parsed rows -> match/queue -> diff -> publish links ─────
const Si = z.object({ scholarshipEditionId: z.string(), pdfUrl: z.string().url(), rows: z.string().min(1), publish: z.string().optional(), reason });
const siAct = adminAction(P.scholarshipsPublish, { schema: Si, resource: (i) => ({ type: "scholarship_edition", id: i.scholarshipEditionId }) }, async (ctx, i) => {
  const views = await repo.listEditionViews();
  const programs = new Map(views.map((v) => [v.program.id, v.program]));
  const universities = new Map(views.map((v) => [v.university.id, v.university]));
  const links = await repo.listScholarshipLinks(i.scholarshipEditionId, { all: true });
  // Rows come from WS-D's deterministic PDF parser; this screen also accepts pasted CSV (university,programme,code,credits,page).
  const rows: SiRow[] = parseCsv(i.rows).map((r) => ({ university: r.university, programme: r.programme, code: r.code || undefined, credits: r.credits ? Number(r.credits) : undefined, page: r.page ? Number(r.page) : undefined }));
  const eds = views.filter((v) => v.edition.reviewStatus === "published").map((v) => v.edition);
  const matches = matchSiRows(rows, eds, programs, universities);
  const matched = matches.flatMap((m) => (m.kind === "matched" ? [m.editionId] : []));
  const prevIds = links.filter((l) => l.scholarshipEditionId !== i.scholarshipEditionId && l.scope === "list").map((l) => l.programEditionId);
  const diff = diffSiLists(prevIds, matched);
  const queue = matches.filter((m) => m.kind !== "matched").length;
  if (i.publish) {
    if (queue > 0) throw new Error(`${queue} row(s) are ambiguous or not in the catalogue. Resolve them first (nothing is dropped silently).`);
    await repo.addLinks(buildSiLinks(i.scholarshipEditionId, matched, { url: i.pdfUrl }), ctx.actor);
    await repo.setSiEligible(matched, true);
    await repo.setSiEligible(diff.removed, false);
  }
  await ctx.write(i.publish ? "scholarship.si_publish" : "scholarship.si_dry_run", { type: "scholarship_edition", id: i.scholarshipEditionId }, { after: { matched: matched.length, queued: queue, added: diff.added.length, removed: diff.removed.length } }, i.reason);
  return { total: rows.length, matched: matched.length, queued: queue, added: diff.added.length, removed: diff.removed.length };
});
export async function runSi(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await siAct(fd);
  if (!r.ok) return failure(fd, { formError: r.error.message, fieldErrors: (r.error.details as { fieldErrors?: Record<string, string> } | undefined)?.fieldErrors });
  redirect(`/admin/scholarships/si?total=${r.data.total}&matched=${r.data.matched}&queued=${r.data.queued}&added=${r.data.added}&removed=${r.data.removed}${fd.get("publish") ? "&ok=1" : ""}`);
}

const Bulk = z.object({ scholarshipEditionId: z.string(), universityId: z.string().optional(), field: z.string().optional(), ids: z.string().optional(), sourceUrl: z.string().url(), reason: z.string().min(5, "Reason required") });
const bulkAct = adminAction(P.scholarshipsEdit, { schema: Bulk, resource: (i) => ({ type: "scholarship_edition", id: i.scholarshipEditionId }) }, async (ctx, i) => {
  const views = await repo.listEditionViews();
  const programs = new Map(views.map((v) => [v.program.id, v.program]));
  const ids = selectForBulkLink(views.filter((v) => v.edition.reviewStatus === "published").map((v) => v.edition), programs, { universityId: i.universityId || undefined, field: i.field || undefined, ids: i.ids ? i.ids.split(/[\s,]+/).filter(Boolean) : undefined });
  const scope = i.ids ? "list" : i.universityId ? "university" : "criteria";
  const n = await repo.addLinks(ids.map((programEditionId) => ({ scholarshipEditionId: i.scholarshipEditionId, programEditionId, scope, source: { url: i.sourceUrl } })), ctx.actor);
  await ctx.write("scholarship.bulk_link", { type: "scholarship_edition", id: i.scholarshipEditionId }, { after: { linked: n } }, i.reason);
  return n;
});
export async function bulkLink(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(bulkAct, fd, `/admin/scholarships/${fd.get("scholarshipEditionId")}`); }
