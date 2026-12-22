"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ProgramEditionSchema, ProgramSchema, UniversitySchema, AdmissionPeriodSchema } from "@/contracts";
import { adminAction } from "@/modules/admin";
import { runForm, str } from "./_lib/run";
import { P } from "./_lib/permissions";
import { dryRunImport } from "./_lib/import";
import * as repo from "./_lib/repo";
import { getStore } from "./_lib/store";
import { parseRequirementsForm } from "./_lib/requirements-form";
import { getCatalog } from "@/modules/catalog";

const reason = z.string().optional();

// ───── editions ─────
const SaveEdition = z.object({ id: z.string(), mode: z.enum(["draft", "submit"]).default("draft"), reason }).passthrough();
const saveEditionAct = adminAction(P.catalogSubmit, { schema: SaveEdition, resource: (i) => ({ type: "edition", id: i.id }) }, async (ctx, input) => {
  const prev = getStore().editions.get(input.id);
  if (!prev) throw new Error("Edition not found");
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
  const saved = repo.saveEditionDraft(draft, ctx.actor, { submit: input.mode === "submit" });
  await ctx.write(input.mode === "submit" ? "edition.submit" : "edition.save_draft", { type: "edition", id: saved.id }, { before: prev, after: saved }, input.reason);
  return saved;
});
export async function saveEdition(fd: FormData) { await runForm(saveEditionAct, fd, `/admin/catalog/editions/${fd.get("id")}`); }

const IdOnly = z.object({ id: z.string(), reason });
const publishAct = adminAction(P.catalogPublish, { schema: IdOnly, resource: (i) => ({ type: "edition", id: i.id }) }, async (ctx, i) => {
  const before = getStore().editions.get(i.id);
  const e = await repo.publishEdition(i.id, { userId: ctx.actor.userId, roles: ctx.actor.roles });
  await ctx.write("edition.publish", { type: "edition", id: i.id }, { before, after: e }, i.reason);
  return e;
});
export async function publishEdition(fd: FormData) { await runForm(publishAct, fd, `/admin/catalog/editions/${fd.get("id")}`); }

const sendBackAct = adminAction(P.catalogPublish, { schema: IdOnly, resource: (i) => ({ type: "edition", id: i.id }) }, async (ctx, i) => {
  const e = repo.sendBack(i.id);
  await ctx.write("edition.send_back", { type: "edition", id: i.id }, { after: e }, i.reason);
  return e;
});
export async function sendBackEdition(fd: FormData) { await runForm(sendBackAct, fd, `/admin/catalog/editions/${fd.get("id")}`); }

const Bulk = z.object({ ids: z.string(), status: z.enum(["open", "closed", "archived"]), reason: z.string().min(1, "Reason required") });
const bulkStatusAct = adminAction(P.catalogEdit, { schema: Bulk }, async (ctx, i) => {
  const ids = i.ids.split(",").filter(Boolean);
  for (const id of ids) { repo.setPublicStatus(id, i.status); }
  await ctx.write("edition.bulk_status", { type: "edition_batch", id: ids.join(",").slice(0, 200) }, { after: { status: i.status, count: ids.length } }, i.reason);
  return ids.length;
});
export async function bulkStatus(fd: FormData) { await runForm(bulkStatusAct, fd, "/admin/catalog"); }

// ───── import (always dry-run first; apply writes DRAFTS only) ─────
const ImportIn = z.object({ format: z.enum(["csv", "json"]), text: z.string().min(1), apply: z.string().optional(), reason });
const importAct = adminAction(P.catalogEdit, { schema: ImportIn }, async (ctx, i) => {
  const report = dryRunImport(i.format, i.text, getStore().editions);
  if (i.apply) {
    if (report.invalid > 0) throw new Error(`${report.invalid} row(s) have errors; fix them and dry-run again.`);
    const n = repo.applyImportedDrafts(report.rows.flatMap((r) => (r.edition ? [r.edition] : [])));
    await ctx.write("edition.import_apply", { type: "edition_batch", id: `import:${n}` }, { after: { rows: n } }, i.reason);
  }
  return report;
});
export async function runImport(fd: FormData) {
  const r = await importAct(fd);
  if (!r.ok) redirect(`/admin/catalog/import?error=${encodeURIComponent(r.error.message)}`);
  redirect(`/admin/catalog/import?valid=${r.data.valid}&invalid=${r.data.invalid}&errors=${encodeURIComponent(r.data.rows.filter((x) => !x.ok).map((x) => `row ${x.row}: ${x.errors.join("; ")}`).join(" | ").slice(0, 1500))}${fd.get("apply") ? "&ok=1" : ""}`);
}

// ───── programmes ─────
const SaveProgram = ProgramSchema.pick({ id: true, slug: true, universityId: true, name: true, level: true, field: true }).extend({ language: z.string().default("en"), credits: z.coerce.number().optional(), reason });
const saveProgramAct = adminAction(P.catalogEdit, { schema: SaveProgram, resource: (i) => ({ type: "program", id: i.id }) }, async (ctx, i) => {
  const prev = getStore().programs.get(i.id);
  const p = repo.saveProgram({ ...(prev ?? { keywords: [], status: "active" as const }), ...i, credits: i.credits || undefined } as never);
  await ctx.write(prev ? "program.update" : "program.create", { type: "program", id: p.id }, { before: prev, after: p }, i.reason);
  return p;
});
export async function saveProgram(fd: FormData) { await runForm(saveProgramAct, fd, "/admin/catalog/programmes"); }

const MergeIn = z.object({ keepId: z.string(), dropId: z.string(), reason: z.string().min(5, "Reason required") });
const mergeProgAct = adminAction(P.catalogEdit, { schema: MergeIn, resource: (i) => ({ type: "program", id: i.keepId }) }, async (ctx, i) => {
  const r = repo.mergePrograms(i.keepId, i.dropId);
  await ctx.write("program.merge", { type: "program", id: i.keepId }, { before: { dropped: i.dropId }, after: r }, i.reason);
  return r;
});
export async function mergePrograms(fd: FormData) { await runForm(mergeProgAct, fd, "/admin/catalog/programmes"); }

// ───── universities ─────
const SaveUni = z.object({
  id: z.string(), name: z.string().min(1), universityCode: z.string().optional(), country: z.string().length(2), city: z.string().optional(),
  website: z.string().optional(), timeZone: z.string().default("Europe/Stockholm"), partnership: z.string().optional(), ranking: z.coerce.number().optional(), status: z.enum(["active", "inactive"]).default("active"), reason,
});
const saveUniAct = adminAction(P.universitiesEdit, { schema: SaveUni, resource: (i) => ({ type: "university", id: i.id }) }, async (ctx, i) => {
  const prev = getStore().universities.get(i.id);
  const u = repo.saveUniversity(UniversitySchema.parse({ id: i.id, name: i.name, universityCode: i.universityCode || undefined, country: i.country, city: i.city || undefined, website: i.website || undefined, timeZone: i.timeZone, partnership: i.partnership === "on", ranking: i.ranking || undefined, status: i.status }));
  await ctx.write(prev ? "university.update" : "university.create", { type: "university", id: u.id }, { before: prev, after: u }, i.reason);
  return u;
});
export async function saveUniversity(fd: FormData) { await runForm(saveUniAct, fd, "/admin/universities"); }

const MergeUni = z.object({ keepId: z.string(), dropId: z.string(), reason: z.string().min(5, "Reason required") });
const mergeUniAct = adminAction(P.universitiesEdit, { schema: MergeUni, resource: (i) => ({ type: "university", id: i.keepId }) }, async (ctx, i) => {
  const r = repo.mergeUniversities(i.keepId, i.dropId);
  await ctx.write("university.merge", { type: "university", id: i.keepId }, { before: { dropped: i.dropId }, after: r }, i.reason);
  return r;
});
export async function mergeUniversities(fd: FormData) { await runForm(mergeUniAct, fd, "/admin/universities"); }

const FileIn = z.object({ universityId: z.string(), name: z.string().min(1), kind: z.enum(["logo", "cover", "document"]), url: z.string().url(), reason });
const fileAct = adminAction(P.universitiesEdit, { schema: FileIn, resource: (i) => ({ type: "university", id: i.universityId }) }, async (ctx, i) => {
  const f = { id: getStore().nextId("file"), ...i };
  getStore().files.push(f);
  await ctx.write("university.file_add", { type: "university", id: i.universityId }, { after: f });
  return f;
});
export async function addUniversityFile(fd: FormData) { await runForm(fileAct, fd, `/admin/universities/${fd.get("universityId")}`); }

// ───── admission periods and portal link templates ─────
const PeriodIn = AdmissionPeriodSchema.omit({ year: true }).extend({ year: z.coerce.number().int(), opensAt: z.string().optional(), closesAt: z.string().optional(), reason });
const periodAct = adminAction(P.catalogEdit, { schema: PeriodIn, resource: (i) => ({ type: "admission_period", id: i.id }) }, async (ctx, i) => {
  const p = AdmissionPeriodSchema.parse({ ...i, opensAt: i.opensAt ? new Date(i.opensAt).toISOString() : undefined, closesAt: i.closesAt ? new Date(i.closesAt).toISOString() : undefined });
  const prev = getStore().periods.get(p.id);
  getStore().periods.set(p.id, p);
  await ctx.write("admission_period.save", { type: "admission_period", id: p.id }, { before: prev, after: p }, i.reason);
  return p;
});
export async function savePeriod(fd: FormData) { await runForm(periodAct, fd, "/admin/catalog/periods"); }

const TplIn = z.object({ addToBasket: z.string().includes("{programCode}"), search: z.string().includes("{programCode}"), listingCrawl: z.string().includes("{periodId}"), reason: z.string().min(5, "Reason required") });
const tplAct = adminAction(P.catalogEdit, { schema: TplIn }, async (ctx, i) => {
  const s = getStore(); const before = s.portalTemplates;
  s.portalTemplates = { ...i, version: before.version + 1 } as typeof before;
  await ctx.write("portal_templates.update", { type: "portal_templates", id: String(s.portalTemplates.version) }, { before, after: s.portalTemplates }, i.reason);
  return s.portalTemplates;
});
export async function saveTemplates(fd: FormData) { await runForm(tplAct, fd, "/admin/catalog/periods"); }

const LinkCheck = z.object({ reason });
const linkCheckAct = adminAction(P.ingestionRun, { schema: LinkCheck }, async (ctx) => {
  const catalog = getCatalog();
  const results: { id: string; ok: boolean }[] = [];
  for (const e of getStore().editions.values()) {
    if (e.reviewStatus !== "published" || e.status === "archived") continue;
    const urls = await catalog.buildPortalUrls(e.id);
    results.push({ id: e.id, ok: !!urls });
  }
  await ctx.write("portal_links.check", { type: "portal_templates", id: "all" }, { after: { checked: results.length, broken: results.filter((r) => !r.ok).length } });
  return results;
});
export async function runLinkCheck(fd: FormData) { await runForm(linkCheckAct, fd, "/admin/catalog/periods"); }

// ───── roll-forward ─────
const RollIn = z.object({ admissionPeriodId: z.string(), universityId: z.string().optional(), capUsd: z.coerce.number().positive().default(25), reason: z.string().min(5, "Reason required") });
const rollAct = adminAction(P.rollforward, { schema: RollIn }, async (ctx, i) => {
  const clones = repo.prepareNextIntake({ admissionPeriodId: i.admissionPeriodId, universityId: i.universityId || undefined });
  await ctx.write("rollforward.prepare", { type: "admission_period", id: i.admissionPeriodId }, { after: { drafts: clones.length, capMicroUsd: Math.round(i.capUsd * 1e6) } }, i.reason);
  return clones;
});
export async function prepareRollForward(fd: FormData) { await runForm(rollAct, fd, "/admin/catalog/roll-forward", (d) => `/admin/catalog/roll-forward?created=${d.length}`); }
