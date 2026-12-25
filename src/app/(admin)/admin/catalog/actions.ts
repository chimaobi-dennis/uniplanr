"use server";
import { failure, type FormState } from "@/components/ui/form-state";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AppError, ProgramEditionSchema, ProgramSchema, UniversitySchema, AdmissionPeriodSchema } from "@/contracts";
import { adminAction } from "@/modules/admin";
import { confirmed, newId, runForm, str } from "./_lib/run";
import { P } from "./_lib/permissions";
import { dryRunImport } from "./_lib/import";
import * as repo from "./_lib/repo";
import { getStore } from "./_lib/store";
import { parseRequirementsForm } from "./_lib/requirements-form";
import { getCatalog, getContentStore } from "@/modules/catalog";

const reason = z.string().optional();

// ───── editions ─────
const SaveEdition = z.object({ id: z.string(), mode: z.enum(["draft", "submit"]).default("draft"), reason }).passthrough();
const saveEditionAct = adminAction(P.catalogSubmit, { schema: SaveEdition, resource: (i) => ({ type: "edition", id: i.id }) }, async (ctx, input) => {
  const prev = (await repo.getEditionView(input.id))?.edition;
  if (!prev) throw new AppError("not_found", "Edition not found");
  const get = (k: string) => str((input as Record<string, unknown>)[k]);
  const dl = (k: string, label: string) => (get(`dl.${k}`) ? { at: new Date(get(`dl.${k}`)!).toISOString(), timeZone: get("tz") ?? "Europe/Stockholm", label } : undefined);
  const money = (k: string) => (get(`${k}.amount`) ? { amountMinor: Math.round(Number(get(`${k}.amount`)) * 100), currency: get("currency") ?? "SEK" } : undefined);
  const draft = ProgramEditionSchema.parse({
    ...prev,
    programCode: get("programCode") ?? prev.programCode,
    status: get("status") ?? prev.status,
    deadlines: { ...prev.deadlines, application: dl("application", "Application deadline"), documents: dl("documents", "Documents deadline") },
    tuition: { ...prev.tuition, tuitionTotal: money("tuitionTotal"), applicationFee: money("applicationFee"), euFree: get("euFree") === "on" },
    requirements: parseRequirementsForm(get),
    needsVerification: (get("needsVerification") ?? "").split(",").map((x) => x.trim()).filter(Boolean),
  });
  // Contributors without catalog.edit may only submit; managers can save drafts too.
  const saved = await repo.saveEditionDraft(draft, ctx.actor, { submit: input.mode === "submit" });
  await ctx.write(input.mode === "submit" ? "edition.submit" : "edition.save_draft", { type: "edition", id: saved.id }, { before: prev, after: saved }, input.reason);
  return saved;
});
export async function saveEdition(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(saveEditionAct, fd, `/admin/catalog/editions/${fd.get("id")}`); }

const IdOnly = z.object({ id: z.string(), reason });
const publishAct = adminAction(P.catalogPublish, { schema: IdOnly, resource: (i) => ({ type: "edition", id: i.id }) }, async (ctx, i) => {
  const before = (await repo.getEditionView(i.id))?.edition;
  const e = await repo.publishEdition(i.id, { userId: ctx.actor.userId, roles: ctx.actor.roles });
  await ctx.write("edition.publish", { type: "edition", id: i.id }, { before, after: e }, i.reason);
  return e;
});
export async function publishEdition(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(publishAct, fd, `/admin/catalog/editions/${fd.get("id")}`); }

const sendBackAct = adminAction(P.catalogPublish, { schema: IdOnly, resource: (i) => ({ type: "edition", id: i.id }) }, async (ctx, i) => {
  const e = await repo.sendBack(i.id, ctx.actor, i.reason);
  await ctx.write("edition.send_back", { type: "edition", id: i.id }, { after: e }, i.reason);
  return e;
});
export async function sendBackEdition(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(sendBackAct, fd, `/admin/catalog/editions/${fd.get("id")}`); }

const Bulk = z.object({ ids: z.string(), status: z.enum(["open", "closed", "archived"]), reason: z.string().min(1, "Reason required"), confirm: confirmed });
const bulkStatusAct = adminAction(P.catalogEdit, { schema: Bulk }, async (ctx, i) => {
  const ids = i.ids.split(",").filter(Boolean);
  for (const id of ids) await repo.setPublicStatus(id, i.status);
  await ctx.write("edition.bulk_status", { type: "edition_batch", id: ids.join(",").slice(0, 200) }, { after: { status: i.status, count: ids.length } }, i.reason);
  return ids.length;
});
export async function bulkStatus(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(bulkStatusAct, fd, "/admin/catalog"); }

// ───── new edition: a blank DRAFT for a programme in an admission period (never published here) ─────
const CreateEdition = z.object({
  programId: z.string().min(1, "Choose a programme"), admissionPeriodId: z.string().min(1, "Choose an admission period"), programCode: z.string().min(1, "Programme code required"),
  applicationDeadline: z.string().optional(), tz: z.string().default("Europe/Stockholm"), reason,
});
type Period = Awaited<ReturnType<typeof repo.listPeriods>>[number];
interface DraftInput { programCode: string; applicationDeadline?: string; tz: string; tuitionTotal?: number; applicationFee?: number; currency?: string }
/** A blank DRAFT edition for a programme in an admission period. Never published from here; everything entered still needs verification. */
function editionDraft(programId: string, period: Period, i: DraftInput) {
  const money = (v: number | undefined) => (v && v > 0 ? { amountMinor: Math.round(v * 100), currency: i.currency ?? "SEK" } : undefined);
  return ProgramEditionSchema.parse({
    id: newId("ed"), programId, programCode: i.programCode, academicYear: period.year, intakeTerm: period.term, admissionPeriodId: period.id,
    status: "expected", reviewStatus: "draft",
    deadlines: i.applicationDeadline ? { application: { at: new Date(i.applicationDeadline).toISOString(), timeZone: i.tz, label: "Application deadline" } } : {},
    tuition: { euFree: true, tuitionTotal: money(i.tuitionTotal), applicationFee: money(i.applicationFee) }, requirements: {},
    portal: { system: "universityadmissions", periodCode: period.portalPeriodCode, periodId: period.portalPeriodId, programCode: i.programCode, linkHealth: "unchecked" },
    sources: [], needsVerification: ["deadlines", "tuition", "requirements"],
  });
}
const createEditionAct = adminAction(P.catalogSubmit, { schema: CreateEdition, resource: (i) => ({ type: "program", id: i.programId }) }, async (ctx, i) => {
  const [program, periods] = await Promise.all([repo.getProgram(i.programId), repo.listPeriods()]);
  const period = periods.find((p) => p.id === i.admissionPeriodId);
  if (!program) throw new AppError("not_found", "Programme not found");
  if (!period) throw new AppError("not_found", "Admission period not found");
  const draft = editionDraft(program.id, period, i);
  const saved = await repo.saveEditionDraft(draft, ctx.actor);
  await ctx.write("edition.create", { type: "edition", id: saved.id }, { after: saved }, i.reason);
  return saved;
});
export async function createEdition(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(createEditionAct, fd, "/admin/catalog/editions/new", (e) => `/admin/catalog/editions/${e.id}`); }

// ───── import (always dry-run first; apply writes DRAFTS only) ─────
const ImportIn = z.object({ format: z.enum(["csv", "json"]), text: z.string().min(1), apply: z.string().optional(), reason });
const importAct = adminAction(P.catalogEdit, { schema: ImportIn }, async (ctx, i) => {
  const existing = new Map((await repo.listEditionViews()).map((v) => [v.edition.id, v.edition]));
  const report = dryRunImport(i.format, i.text, existing);
  if (i.apply) {
    if (report.invalid > 0) throw new Error(`${report.invalid} row(s) have errors; fix them and dry-run again.`);
    const n = await repo.applyImportedDrafts(report.rows.flatMap((r) => (r.edition ? [r.edition] : [])), ctx.actor);
    await ctx.write("edition.import_apply", { type: "edition_batch", id: `import:${n}` }, { after: { rows: n } }, i.reason);
  }
  return report;
});
export async function runImport(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await importAct(fd);
  if (!r.ok) return failure(fd, { formError: r.error.message, fieldErrors: (r.error.details as { fieldErrors?: Record<string, string> } | undefined)?.fieldErrors });
  redirect(`/admin/catalog/import?valid=${r.data.valid}&invalid=${r.data.invalid}&errors=${encodeURIComponent(r.data.rows.filter((x) => !x.ok).map((x) => `row ${x.row}: ${x.errors.join("; ")}`).join(" | ").slice(0, 1500))}${fd.get("apply") ? "&ok=1" : ""}`);
}

// ───── programmes ─────
const blank = (v: unknown) => (v === "" || v === null ? undefined : v);
const num = z.preprocess(blank, z.coerce.number().positive().optional());
/** Creating a programme also creates its first draft edition when an admission period is chosen, so a new programme is never left without data. */
const SaveProgram = ProgramSchema.pick({ id: true, slug: true, universityId: true, name: true, level: true, field: true }).extend({
  language: z.string().trim().min(2).max(8).default("en"), credits: num, durationMonths: z.preprocess(blank, z.coerce.number().int().positive().max(120).optional()),
  studyPace: z.preprocess(blank, z.enum(["full_time", "part_time"]).optional()), description: z.string().trim().max(4000).optional(), reason,
  admissionPeriodId: z.preprocess(blank, z.string().optional()), programCode: z.string().trim().optional(), applicationDeadline: z.preprocess(blank, z.string().optional()),
  tz: z.string().default("Europe/Stockholm"), currency: z.preprocess(blank, z.string().length(3).toUpperCase().optional()), tuitionTotal: num, applicationFee: num,
}).superRefine((v, ctx) => {
  if (!v.admissionPeriodId) return;
  if (!v.programCode) ctx.addIssue({ code: "custom", path: ["programCode"], message: "Programme code is required for the first edition" });
  if ((v.tuitionTotal || v.applicationFee) && !v.currency) ctx.addIssue({ code: "custom", path: ["currency"], message: "Choose a currency for the fees" });
});
const saveProgramAct = adminAction(P.catalogEdit, { schema: SaveProgram, resource: (i) => ({ type: "program", id: i.id }) }, async (ctx, i) => {
  const prev = await repo.getProgram(i.id);
  // Check the edition's inputs before anything is written: a failure here leaves nothing behind.
  const period = i.admissionPeriodId ? (await repo.listPeriods()).find((p) => p.id === i.admissionPeriodId) : undefined;
  if (i.admissionPeriodId && !period) throw new AppError("not_found", "Admission period not found");
  const { description, admissionPeriodId: _p, programCode: _c, applicationDeadline: _d, tz: _t, currency: _cu, tuitionTotal: _tt, applicationFee: _af, reason: _r, ...fields } = i;
  void _p; void _c; void _d; void _t; void _cu; void _tt; void _af; void _r;
  const editorial = description ? { ...(prev?.editorial ?? {}), about: description } : prev?.editorial;
  const p = await repo.saveProgram({ ...(prev ?? { keywords: [], status: "active" as const }), ...fields, ...(editorial ? { editorial } : {}) } as never, ctx.actor.userId);
  await ctx.write(prev ? "program.update" : "program.create", { type: "program", id: p.id }, { before: prev, after: p }, i.reason);
  if (!period) return { program: p, edition: null as { id: string } | null };
  try {
    const saved = await repo.saveEditionDraft(editionDraft(p.id, period, { programCode: i.programCode!, applicationDeadline: i.applicationDeadline, tz: i.tz, tuitionTotal: i.tuitionTotal, applicationFee: i.applicationFee, currency: i.currency }), ctx.actor);
    await ctx.write("edition.create", { type: "edition", id: saved.id }, { after: saved }, i.reason);
    return { program: p, edition: saved };
  } catch (e) {
    throw new AppError("conflict", `The programme was created, but its first edition was not: ${e instanceof Error ? e.message : "unknown error"}. Add the edition from Editions, New.`);
  }
});
export async function saveProgram(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(saveProgramAct, fd, "/admin/catalog/programmes", (r) => (r.edition ? `/admin/catalog/editions/${r.edition.id}` : "/admin/catalog/programmes")); }

const MergeIn = z.object({ keepId: z.string(), dropId: z.string(), reason: z.string().min(5, "Reason required"), confirm: confirmed });
const mergeProgAct = adminAction(P.catalogEdit, { schema: MergeIn, resource: (i) => ({ type: "program", id: i.keepId }) }, async (ctx, i) => {
  const r = await repo.mergePrograms(i.keepId, i.dropId, ctx.actor.userId);
  await ctx.write("program.merge", { type: "program", id: i.keepId }, { before: { dropped: i.dropId }, after: r }, i.reason);
  return r;
});
export async function mergePrograms(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(mergeProgAct, fd, "/admin/catalog/programmes"); }

// ───── universities ─────
const SaveUni = z.object({
  id: z.string(), name: z.string().min(1), universityCode: z.string().optional(), country: z.string().length(2), city: z.string().optional(),
  website: z.string().optional(), timeZone: z.string().default("Europe/Stockholm"), partnership: z.string().optional(), ranking: z.coerce.number().optional(), status: z.enum(["active", "inactive"]).default("active"), reason,
});
const saveUniAct = adminAction(P.universitiesEdit, { schema: SaveUni, resource: (i) => ({ type: "university", id: i.id }) }, async (ctx, i) => {
  const prev = await repo.getUniversity(i.id);
  const u = await repo.saveUniversity(UniversitySchema.parse({ id: i.id, name: i.name, universityCode: i.universityCode || undefined, country: i.country, city: i.city || undefined, website: i.website || undefined, timeZone: i.timeZone, partnership: i.partnership === "on", ranking: i.ranking || undefined, status: i.status }), ctx.actor.userId);
  await ctx.write(prev ? "university.update" : "university.create", { type: "university", id: u.id }, { before: prev, after: u }, i.reason);
  return u;
});
export async function saveUniversity(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(saveUniAct, fd, "/admin/universities"); }

const MergeUni = z.object({ keepId: z.string(), dropId: z.string(), reason: z.string().min(5, "Reason required"), confirm: confirmed });
const mergeUniAct = adminAction(P.universitiesEdit, { schema: MergeUni, resource: (i) => ({ type: "university", id: i.keepId }) }, async (ctx, i) => {
  const r = await repo.mergeUniversities(i.keepId, i.dropId, ctx.actor.userId);
  await ctx.write("university.merge", { type: "university", id: i.keepId }, { before: { dropped: i.dropId }, after: r }, i.reason);
  return r;
});
export async function mergeUniversities(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(mergeUniAct, fd, "/admin/universities"); }

const FileIn = z.object({ universityId: z.string(), name: z.string().min(1), kind: z.enum(["logo", "cover", "document"]), url: z.string().url(), reason });
const fileAct = adminAction(P.universitiesEdit, { schema: FileIn, resource: (i) => ({ type: "university", id: i.universityId }) }, async (ctx, i) => {
  const f = { id: getStore().nextId("file"), ...i };
  await getContentStore().addFile(f);
  await ctx.write("university.file_add", { type: "university", id: i.universityId }, { after: f });
  return f;
});
export async function addUniversityFile(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(fileAct, fd, `/admin/universities/${fd.get("universityId")}`); }

// ───── admission periods and portal link templates ─────
const PeriodIn = AdmissionPeriodSchema.omit({ year: true }).extend({ year: z.coerce.number().int(), opensAt: z.string().optional(), closesAt: z.string().optional(), reason });
const periodAct = adminAction(P.catalogEdit, { schema: PeriodIn, resource: (i) => ({ type: "admission_period", id: i.id }) }, async (ctx, i) => {
  const p = AdmissionPeriodSchema.parse({ ...i, opensAt: i.opensAt ? new Date(i.opensAt).toISOString() : undefined, closesAt: i.closesAt ? new Date(i.closesAt).toISOString() : undefined });
  const prev = (await repo.listPeriods()).find((x) => x.id === p.id);
  const saved = await repo.savePeriod(p, ctx.actor.userId);
  await ctx.write("admission_period.save", { type: "admission_period", id: saved.id }, { before: prev, after: saved }, i.reason);
  return saved;
});
export async function savePeriod(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(periodAct, fd, "/admin/catalog/periods"); }

const hasProgramCode = (v: string) => /\{(program_code|programCode)\}/.test(v);
const hasPeriodId = (v: string) => /\{(period_id|periodId)\}/.test(v);
const TplIn = z.object({ addToBasket: z.string().refine(hasProgramCode, "Needs {program_code}"), search: z.string().refine(hasProgramCode, "Needs {program_code}"), listingCrawl: z.string().refine(hasPeriodId, "Needs {period_id}"), reason: z.string().min(5, "Reason required") });
const tplAct = adminAction(P.catalogEdit, { schema: TplIn }, async (ctx, i) => {
  const before = await repo.getTemplates();
  const after = await repo.saveTemplates({ addToBasket: i.addToBasket, search: i.search, listingCrawl: i.listingCrawl }, ctx.actor.userId);
  await ctx.write("portal_templates.update", { type: "portal_templates", id: String(after.version) }, { before, after }, i.reason);
  return after;
});
export async function saveTemplates(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(tplAct, fd, "/admin/catalog/periods"); }

const LinkCheck = z.object({ reason });
const linkCheckAct = adminAction(P.ingestionRun, { schema: LinkCheck }, async (ctx) => {
  const catalog = getCatalog();
  const results: { id: string; ok: boolean }[] = [];
  for (const { edition: e } of await repo.listEditionViews()) {
    if (e.reviewStatus !== "published" || e.status === "archived") continue;
    const urls = await catalog.buildPortalUrls(e.id);
    const ok = !!urls && /^https?:\/\//.test(urls.addToBasket) && !urls.addToBasket.includes("{");
    await catalog.setLinkHealth(e.id, ok ? "ok" : "broken");
    results.push({ id: e.id, ok });
  }
  await ctx.write("portal_links.check", { type: "portal_templates", id: "all" }, { after: { checked: results.length, broken: results.filter((r) => !r.ok).length } });
  return results;
});
export async function runLinkCheck(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(linkCheckAct, fd, "/admin/catalog/periods"); }

// ───── roll-forward ─────
const RollIn = z.object({ admissionPeriodId: z.string(), universityId: z.string().optional(), capUsd: z.coerce.number().positive().default(25), reason: z.string().min(5, "Reason required") });
const rollAct = adminAction(P.rollforward, { schema: RollIn }, async (ctx, i) => {
  const clones = await repo.prepareNextIntake({ admissionPeriodId: i.admissionPeriodId, universityId: i.universityId || undefined }, ctx.actor);
  await ctx.write("rollforward.prepare", { type: "admission_period", id: i.admissionPeriodId }, { after: { drafts: clones.length, capMicroUsd: Math.round(i.capUsd * 1e6) } }, i.reason);
  return clones;
});
export async function prepareRollForward(_prev: FormState, fd: FormData): Promise<FormState> { return runForm(rollAct, fd, "/admin/catalog/roll-forward", (d) => `/admin/catalog/roll-forward?created=${d.length}`); }
