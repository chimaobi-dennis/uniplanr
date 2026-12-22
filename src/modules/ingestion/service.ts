import type { AnomalyFlag, AdmissionPeriod, University, Program as Program_, IngestionJob, Page, PageRequest, ProgramEdition, ProgramEditionView, ReviewItem as ContractReviewItem } from "@/contracts";
import type { IngestionApi } from "./api";
import { factsToEditionPatch } from "./contract-adapter";
import { extractProgram, type AiRun, type PageInput } from "./extraction";
import { InMemoryStore, type IngestionStore, type StoredItem } from "./store";
import { datesShiftedOneYear, type FieldDiff } from "./diff";
import { matchListingToProgram, type AiMatchFn, type Listing } from "./matching";
import { parseListing } from "./portal/parse-listing";
import { parseRows } from "./portal/parse-rows";
import { buildCatalogIndex, diffAgainstEdition, parseIntake, resolveAgainstCatalog, type CatalogIndex, type Intake } from "./catalog-match";
import { normaliseUniversity, sha256Hex } from "./text";
import type { RawProgram } from "./types";
import { parseSiTableText, type SiAiFallback, type SiRow } from "./pdf/si-table";
import { previewCost, rollForward, type CostPreview, type RollForwardRow } from "./rollforward";
import { matchSiRows, type CatalogueEdition, type SiMatch } from "./si-match";
import type { Edition, ExtractedFacts, Program } from "./types";

export class IngestionError extends Error {
  constructor(public code: "BUDGET_EXCEEDED" | "NOT_FOUND" | "INVALID" | "ALREADY_DECIDED" | "NOT_REVIEWED" | "CATALOG_UNAVAILABLE", message: string) {
    super(message);
  }
}

const MICRO = 1_000_000;
/** Rough cost model in micro-USD, used for the pre-run estimate (real spend comes from ai.run usage). */
export const COST_MICRO = { perListingRow: 4_000, perAmbiguousMatch: 1_000, perDiffSummary: 800 };

type Source = Parameters<IngestionApi["startIngestion"]>[0];

export interface JobList {
  jobs: IngestionJob[];
  totals: { count: number; byStatus: Record<string, number>; estimatedCostMicroUsd: number };
}

export interface PrepareNextIntakeInput {
  admissionPeriodId: string;
  /** new programCode -> draft edition id in the catalog (so items can be applied later). */
  draftEditionIds?: Record<string, string>;
  programs: Program[];
  prevEditions: Edition[];
  listings: Listing[];
  newFacts: Record<string, ExtractedFacts>; // by new program code
  newHashes?: Record<string, string>; // prevEditionId -> fresh content hash
  costCapMicroUsd?: number;
  actorId: string;
}

export interface IngestionService extends IngestionApi {
  listJobs(): Promise<JobList>;
  /** Roll-forward: returns the job and queued ReviewItems (match_or_create / discontinued / edition_diff). Never publishes. */
  prepareNextIntake(input: PrepareNextIntakeInput): Promise<{ job: IngestionJob; items: ContractReviewItem[]; preview: CostPreview }>;
  /** Single ambiguous-listing resolution item. */
  matchListing(listing: Listing, programs: Program[], jobId?: string): Promise<ContractReviewItem>;
  /** Parse SI table text (pdf text extraction happens upstream). AI fallback is injected where wired. */
  parseSiPdf(input: { text: string }): SiRow[];
  /** Same matcher the SI wizard can call. */
  matchSiRows(rows: SiRow[], editions: CatalogueEdition[]): SiMatch[];
  rejectReason(itemId: string): Promise<string | null>;
  /** Extract one page with the injected AI, queue the result as a review item. Reports "ai_not_configured" instead of failing. */
  extractPage(input: { jobId?: string; page: PageInput; editionId?: string; previousHash?: string | null; label?: string }): Promise<{ status: string; item: ContractReviewItem | null; costMicroUsd: number; error?: string }>;
  /** Write approved item values into the draft edition through the catalog port (does not publish). */
  applyItem(itemId: string, actorId: string): Promise<ProgramEdition>;
  /** Publish a human-reviewed edition via catalog.publishEdition (which emits edition.published). Refuses while items are pending. */
  publishReviewed(editionId: string, actorId: string): Promise<ProgramEdition>;
  publishAllReviewed(actorId: string): Promise<{ published: string[]; skipped: { editionId: string; label: string; reason: string }[] }>;
  /** True when an AI function was supplied. */
  aiConfigured(): boolean;
}

/** Catalog write port (WS-J2). `publishEdition` is the only place `edition.published` is emitted. */
export interface CatalogPort {
  getEdition(id: string): Promise<{ edition: ProgramEdition } | null>;
  upsertEdition(edition: ProgramEdition, actorId: string): Promise<ProgramEdition>;
  publishEdition(editionId: string, actorId: string): Promise<ProgramEdition>;
  /** Optional reads: when present, pasted rows are matched against what the catalogue already holds (every edition, drafts included). */
  listAllEditions?(): Promise<ProgramEditionView[]>;
  listAdmissionPeriods?(): Promise<AdmissionPeriod[]>;
  /** Optional writes for pasted rows: a new programme needs its university and a saved programme. */
  listAllUniversities?(): Promise<University[]>;
  saveProgram?(p: Program_, actorId: string): Promise<Program_>;
}

export interface ServiceDeps {
  now?: () => Date;
  store?: IngestionStore;
  catalog?: CatalogPort;
  aiRun?: AiRun;
}

/** AI helpers built on an injected AiRun (task keys: ingest.match, ingest.summarize_diff, scholarship.extract). */
export const aiMatchFrom = (ai: AiRun): AiMatchFn => async (i) => (await ai("ingest.match", i)).output as Awaited<ReturnType<AiMatchFn>>;
export const aiSummarizeFrom = (ai: AiRun) => async (diffs: FieldDiff[], anomalies: unknown[]) => ((await ai("ingest.summarize_diff", { diffs, anomalies })).output as { summary: string }).summary;
export const siFallbackFrom = (ai: AiRun): SiAiFallback => async (lines) => ((await ai("scholarship.extract", { lines })).output as { rows: SiRow[] }).rows;

const toFlags = (kinds: string[]): AnomalyFlag[] => kinds as AnomalyFlag[];

function toContractDiffs(diffs: FieldDiff[]): ContractReviewItem["diffs"] {
  return diffs.map((d) => ({
    path: d.field,
    before: d.before,
    after: d.after,
    expected: (d.field === "deadlines" || d.field === "startDate" || d.field === "endDate") && datesShiftedOneYear(d.before, d.after),
  }));
}

export function createIngestionService(deps: ServiceDeps = {}): IngestionService {
  const store: IngestionStore = deps.store ?? new InMemoryStore();
  const now = () => (deps.now?.() ?? new Date()).toISOString();
  const nid = () => crypto.randomUUID();

  async function newJob(source: Source, estimate: number, status: IngestionJob["status"], counts: IngestionJob["counts"]): Promise<IngestionJob> {
    const job: IngestionJob = {
      id: nid(), kind: source.kind, sourceUrl: source.url, admissionPeriodId: source.admissionPeriodId, status, counts,
      estimatedCostMicroUsd: estimate, costCapMicroUsd: source.costCapMicroUsd, startedAt: now(),
    };
    await store.putJob(job);
    return job;
  }
  async function put(i: Omit<ContractReviewItem, "id" | "status">): Promise<ContractReviewItem> {
    const item = { ...i, id: nid(), status: "pending" as const } as ContractReviewItem;
    await store.putItem(item);
    return item;
  }
  function refuseOverCap(estimate: number, cap?: number) {
    if (cap != null && estimate > cap) throw new IngestionError("BUDGET_EXCEEDED", `estimate ${estimate} micro-USD exceeds cap ${cap}`);
  }
  function itemFromRow(jobId: string, r: RollForwardRow, newFacts?: ExtractedFacts, draftId?: string): Promise<ContractReviewItem> {
    const label = r.listing?.name ?? r.programId ?? "programme";
    if (r.kind === "missing_this_year") {
      return put({ jobId, kind: "discontinued", subject: { type: "program", id: r.programId ?? undefined, label }, proposed: { maybeDiscontinued: true }, diffs: [], evidence: [], anomalies: ["not_listed_this_year"], summary: r.summary });
    }
    if (r.kind === "ambiguous" || r.kind === "new_program") {
      return put({
        jobId, kind: r.kind === "ambiguous" ? "match_or_create" : "new_edition",
        subject: { type: "program", id: r.programId ?? undefined, label },
        proposed: { listing: r.listing, candidateProgramId: r.programId, verdict: r.match?.verdict, confidence: r.match?.confidence, preselected: r.match?.preselected ?? false },
        diffs: [], evidence: [], anomalies: [], summary: r.summary,
      });
    }
    return put({
      jobId, kind: "edition_diff", subject: { type: "program_edition", id: draftId ?? r.prevEditionId ?? undefined, label },
      proposed: { programCode: r.listing?.programCode, bulkAcceptable: r.bulkAcceptable, facts: newFacts }, diffs: toContractDiffs(r.diffs),
      evidence: [], anomalies: toFlags(r.anomalies.map((a) => a.kind)), summary: r.summary,
    });
  }

  const decide = async (id: string, status: "approved" | "rejected" | "edited", actorId: string, patch: Partial<StoredItem> = {}) => {
    const i = await store.getItem(id);
    if (!i) throw new IngestionError("NOT_FOUND", `review item ${id} not found`);
    if (i.status !== "pending") throw new IngestionError("ALREADY_DECIDED", `review item ${id} already ${i.status}`);
    const n = { ...i, ...patch, status, decidedBy: actorId, decidedAt: now() } as StoredItem;
    await store.putItem(n);
    return n;
  };
  const strip = (i: StoredItem): ContractReviewItem => {
    const c = { ...i };
    delete c.note;
    return c;
  };
  const needCatalog = () => {
    if (!deps.catalog) throw new IngestionError("CATALOG_UNAVAILABLE", "catalog port is not configured");
    return deps.catalog;
  };


  /** The catalogue as the matcher sees it. Empty when the port cannot list editions (then every row is new, as before). */
  async function loadCatalogIndex(): Promise<CatalogIndex | null> {
    if (!deps.catalog?.listAllEditions) return null;
    return buildCatalogIndex(await deps.catalog.listAllEditions());
  }
  async function fallbackIntake(admissionPeriodId?: string): Promise<Intake | null> {
    if (!admissionPeriodId || !deps.catalog?.listAdmissionPeriods) return null;
    const p = (await deps.catalog.listAdmissionPeriods()).find((x) => x.id === admissionPeriodId);
    return p ? { academicYear: p.year, intakeTerm: p.term } : null;
  }

  /**
   * One review item per parsed row, matched against the catalogue first:
   *  - the edition already exists -> `edition_diff` with the field differences (nothing queued when nothing differs)
   *  - the programme exists but not this round -> `new_edition` for that programme
   *  - an uncertain match -> `match_or_create` (a person decides, never a silent duplicate)
   *  - otherwise a new programme.
   * Every item carries the page or row it came from as evidence.
   */
  async function queueRows(source: Source, programs: RawProgram[], skipped: { index: number; reason: string }[], total: number, unit: "card" | "row"): Promise<IngestionJob> {
    const estimate = programs.length * COST_MICRO.perListingRow;
    refuseOverCap(estimate, source.costCapMicroUsd);
    const index = await loadCatalogIndex();
    const fallback = await fallbackIntake(source.admissionPeriodId);
    const hash = await sha256Hex(source.content ?? "");
    const fetchedAt = now();
    const validUrl = (u: string | undefined) => { try { return u ? new URL(u).toString() : undefined; } catch { return undefined; } };
    const jobId = nid();
    let matched = 0, unchanged = 0, ambiguous = 0, fresh = 0;
    const items: Omit<ContractReviewItem, "id" | "status">[] = [];
    for (const p of programs) {
      const url = validUrl(p.universityUrl) ?? validUrl(source.url);
      const evidence: ContractReviewItem["evidence"] = url ? [{ url, quote: `${p.name}, ${p.university}${p.programCode ? `, code ${p.programCode}` : ""}`, contentHash: hash, fetchedAt }] : [];
      const label = p.name;
      const res = index ? resolveAgainstCatalog(p, index, fallback) : ({ kind: "new_program" } as const);
      if (res.kind === "edition") {
        matched++;
        const { diffs, anomalies } = diffAgainstEdition(p, res.view);
        if (!diffs.length) { unchanged++; continue; }
        items.push({ jobId, kind: "edition_diff", subject: { type: "program_edition", id: res.view.edition.id, label }, proposed: { ...p, catalogMatch: { kind: "edition", editionId: res.view.edition.id, programId: res.view.program.id } }, diffs, evidence, anomalies, summary: `${p.university}: ${diffs.length} change${diffs.length === 1 ? "" : "s"} against the existing ${res.view.edition.intakeTerm} ${res.view.edition.academicYear} edition` });
      } else if (res.kind === "new_edition") {
        matched++;
        items.push({ jobId, kind: "new_edition", subject: { type: "program_edition", label }, proposed: { ...p, catalogMatch: { kind: "new_edition", programId: res.programId } }, diffs: [], evidence, anomalies: [], summary: `${p.university}: new round of an existing programme` });
      } else if (res.kind === "ambiguous") {
        ambiguous++;
        items.push({ jobId, kind: "match_or_create", subject: { type: "program", id: res.programId, label }, proposed: { ...p, catalogMatch: { kind: "ambiguous", programId: res.programId, candidates: res.candidates, evidence: res.evidence } }, diffs: [], evidence, anomalies: [], summary: `${p.university}: may be an existing programme, decide whether to link or create` });
      } else {
        fresh++;
        items.push({ jobId, kind: "new_edition", subject: { type: "program_edition", label }, proposed: { ...p, catalogMatch: { kind: "new_program" } }, diffs: [], evidence, anomalies: [], summary: `${p.university}${p.programCode ? `, ${p.programCode}` : ""}` });
      }
    }
    const notes = [
      `Read ${total} ${unit}${total === 1 ? "" : "s"}: ${programs.length} understood, ${skipped.length} skipped.`,
      ...(index ? [`${matched} matched an existing programme (${unchanged} with nothing new), ${ambiguous} need a decision, ${fresh} look new.`] : []),
      ...skipped.slice(0, 20).map((s) => `Skipped ${unit} ${s.index + 1}: ${s.reason}.`),
      ...(skipped.length > 20 ? [`...and ${skipped.length - 20} more skipped.`] : []),
    ];
    const job: IngestionJob = {
      id: jobId, kind: source.kind, sourceUrl: source.url, admissionPeriodId: source.admissionPeriodId, status: "needs_review",
      counts: { fetched: total, extracted: programs.length, matched, queued: items.length, failed: skipped.length }, notes,
      estimatedCostMicroUsd: estimate, costCapMicroUsd: source.costCapMicroUsd, startedAt: now(),
    };
    await store.putJob(job);
    for (const i of items) await store.putItem({ ...i, id: nid(), status: "pending" } as StoredItem);
    return job;
  }


  const slugify = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const minor = (v: number) => Math.round(v * 100);
  /** Stockholm is UTC+2 from April to September, UTC+1 otherwise (the deadline falls on a calendar day, not on a clock-change hour). */
  const stockholmEnd = (day: string) => `${day}T23:59:59${/^\d{4}-(0[4-9])-/.test(day) ? "+02:00" : "+01:00"}`;

  /**
   * Writes an approved pasted row into the catalogue as a DRAFT (never published): an existing edition is updated with what the row
   * states; a new round or new programme is created. Returns the edition id, or why nothing was written.
   */
  async function writeRow(item: StoredItem, actorId: string): Promise<{ editionId?: string; note?: string }> {
    const cat = deps.catalog;
    const raw = item.proposed as (RawProgram & { catalogMatch?: { kind: string; editionId?: string; programId?: string } }) | null;
    const m = raw?.catalogMatch;
    if (!cat || !raw || !m) return {};
    const evidence = item.evidence[0];
    const tuition = (cur: ProgramEdition["tuition"]): ProgramEdition["tuition"] => {
      const cc = raw.currency || "SEK";
      return { ...cur, euFree: cur.euFree ?? true,
        ...(raw.totalTuitionSek != null ? { tuitionTotal: { amountMinor: minor(raw.totalTuitionSek), currency: cc } } : {}),
        ...(raw.firstTuitionSek != null ? { tuitionFirstInstalment: { amountMinor: minor(raw.firstTuitionSek), currency: cc } } : {}) };
    };
    const overlay = (e: ProgramEdition): ProgramEdition => {
      const needs = e.needsVerification.filter((k) => !(k === "tuition" && raw.totalTuitionSek != null) && !(k === "deadline" && raw.applicationDeadline));
      return {
        ...e,
        programCode: raw.programCode || e.programCode,
        portal: { ...e.portal, programCode: raw.programCode || e.portal.programCode },
        tuition: tuition(e.tuition),
        deadlines: raw.applicationDeadline ? { ...e.deadlines, application: { at: stockholmEnd(raw.applicationDeadline), timeZone: "Europe/Stockholm", label: "Application deadline" } } : e.deadlines,
        sources: evidence && !e.sources.some((x) => x.source.url === evidence.url) ? [...e.sources, { id: nid(), kind: "manual" as const, source: evidence }] : e.sources,
        needsVerification: needs,
      };
    };
    if (m.kind === "edition" && m.editionId) {
      const cur = await cat.getEdition(m.editionId);
      if (!cur) return { note: "the edition no longer exists" };
      if (cur.edition.reviewStatus === "published") return { editionId: m.editionId, note: "the edition is already published; reopen it as a draft to apply these changes" };
      return { editionId: (await cat.upsertEdition(overlay(cur.edition), actorId)).id };
    }
    // a new round of an existing programme, or a new programme: both need the period the edition belongs to
    const periods = (await cat.listAdmissionPeriods?.()) ?? [];
    const intake = parseIntake(raw.periodLabel);
    const jobPeriodId = item.jobId ? (await store.getJob(item.jobId))?.admissionPeriodId : undefined;
    const period = periods.find((x) => x.id === jobPeriodId) ?? (intake ? periods.find((x) => x.year === intake.academicYear && x.term === intake.intakeTerm) : undefined);
    if (!period) return { note: "no admission period to attach the new edition to; choose a period when starting the run" };
    let programId = m.programId;
    if (!programId) {
      if (!cat.listAllUniversities || !cat.saveProgram) return { note: "the catalogue cannot create programmes from here" };
      const uni = (await cat.listAllUniversities()).find((u) => normaliseUniversity(u.name) === normaliseUniversity(raw.university));
      if (!uni) return { note: `university "${raw.university}" is not in the catalogue; add it first, then approve again` };
      const prog = await cat.saveProgram({
        id: nid(), slug: `${uni.slug || slugify(uni.name)}-${slugify(raw.name)}`.slice(0, 150), universityId: uni.id, name: raw.name,
        level: raw.level, field: raw.fields?.[0] ?? raw.subjectAreas[0] ?? "general", language: /english|^en$/i.test(raw.language) || !raw.language ? "en" : raw.language.toLowerCase().slice(0, 2),
        ...(raw.credits ? { credits: raw.credits } : {}), ...(raw.durationYears ? { durationMonths: Math.round(raw.durationYears * 12) } : {}), keywords: [], status: "active",
      }, actorId);
      programId = prog.id;
    }
    const base: ProgramEdition = {
      id: nid(), programId, programCode: "", academicYear: period.year, intakeTerm: period.term, admissionPeriodId: period.id, status: "expected", reviewStatus: "draft",
      deadlines: {}, tuition: { euFree: true }, requirements: { languages: [], prerequisites: [], documents: [], selectionCriteria: [], otherNotes: [] },
      portal: { system: "universityadmissions", periodCode: period.portalPeriodCode, periodId: period.portalPeriodId, programCode: "", linkHealth: "unchecked" },
      sources: [], needsVerification: ["tuition", "deadline", "requirements"],
    };
    return { editionId: (await cat.upsertEdition(overlay(base), actorId)).id };
  }

  return {
    async startIngestion(source) {
      if (source.kind === "portal_listing" || source.kind === "manual_html") {
        if (!source.content) return newJob(source, 0, "queued", {});
        // Portal listings always carry a code; a manual paste may be a university page whose programmes have none yet.
        const parsed = parseListing(source.content, { requireCode: source.kind === "portal_listing" });
        return queueRows(source, parsed.programs, parsed.skipped, parsed.totalCards, "card");
      }
      if (source.kind === "csv" || source.kind === "university_page") {
        // Pasted rows (CSV or JSON) are processed right away. A university page given only by URL still needs a fetch worker.
        if (!source.content) return newJob(source, 0, "queued", {});
        const rows = parseRows(source.content);
        if (rows.error) throw new IngestionError("INVALID", rows.error);
        return queueRows(source, rows.programs, rows.skipped, rows.total, "row");
      }
      if (source.kind === "si_pdf") {
        if (!source.content) return newJob(source, 0, "queued", {});
        const rows = parseSiTableText(source.content);
        const job = await newJob(source, 0, "needs_review", { fetched: 1, extracted: rows.rows.length, queued: rows.rows.length + rows.unparsedLines.length });
        for (const r of rows.rows) await put({ jobId: job.id, kind: "si_row", subject: { type: "program", label: r.programName }, proposed: r, diffs: [], evidence: [], anomalies: [], summary: `${r.university}${r.programCode ? ", " + r.programCode : ""}` });
        for (const u of rows.unparsedLines) await put({ jobId: job.id, kind: "si_row", subject: { type: "program", label: "unreadable line" }, proposed: { unparsed: u.text, page: u.page }, diffs: [], evidence: [], anomalies: [], summary: "Could not parse; review manually" });
        return job;
      }
      return newJob(source, 0, "queued", {});
    },
    getJob: (id) => store.getJob(id),
    async listJobs() {
      const list = await store.listJobs();
      const byStatus: Record<string, number> = {};
      for (const j of list) byStatus[j.status] = (byStatus[j.status] ?? 0) + 1;
      return { jobs: list, totals: { count: list.length, byStatus, estimatedCostMicroUsd: list.reduce((s, j) => s + (j.estimatedCostMicroUsd ?? 0), 0) } };
    },
    async listReviewItems(f, page?: Partial<PageRequest>): Promise<Page<ContractReviewItem>> {
      const all = (await store.listItems(f)).map(strip);
      const start = page?.cursor ? Number(page.cursor) : 0;
      const limit = page?.limit ?? 50;
      return { items: all.slice(start, start + limit), nextCursor: start + limit < all.length ? String(start + limit) : null };
    },
    // approve never publishes: publishing is a separate human action
    async approve(id, actorId) {
      const done = await decide(id, "approved", actorId);
      // A pasted or uploaded row is written to the catalogue as a draft the moment it is approved. A refusal is kept on the item, not thrown: the decision stands.
      if ((done.proposed as { catalogMatch?: unknown } | null)?.catalogMatch) {
        try {
          const w = await writeRow(done, actorId);
          const next = { ...done, ...(w.editionId && !done.subject.id ? { subject: { ...done.subject, type: "program_edition" as const, id: w.editionId } } : {}), note: w.note ? `Not applied: ${w.note}` : done.note ?? null } as StoredItem;
          await store.putItem(next);
          return strip(next);
        } catch (e) {
          const next = { ...done, note: `Not applied: ${e instanceof Error ? e.message : "unknown error"}` } as StoredItem;
          await store.putItem(next);
          return strip(next);
        }
      }
      return strip(done);
    },
    async reject(id, actorId, reason) {
      if (!reason?.trim()) throw new IngestionError("INVALID", "a reject reason is required");
      return strip(await decide(id, "rejected", actorId, { note: reason }));
    },
    async edit(id, proposed, actorId) { return strip(await decide(id, "edited", actorId, { proposed })); },
    async scheduleRefresh() {},
    rejectReason: async (id) => (await store.getItem(id))?.note ?? null,
    aiConfigured: () => !!deps.aiRun,

    async prepareNextIntake(inp) {
      const preview = previewCost({
        prevEditions: inp.prevEditions.map((e) => ({ id: e.id, contentHash: e.sourceUrls.find((s) => s.contentHash)?.contentHash ?? null })),
        newHashes: inp.newHashes ?? {}, ambiguousExpected: 0, capUsd: (inp.costCapMicroUsd ?? Number.MAX_SAFE_INTEGER) / MICRO,
      });
      const estimateMicro = Math.round(preview.estimateUsd * MICRO);
      refuseOverCap(estimateMicro, inp.costCapMicroUsd);
      const rows = await rollForward({
        programs: inp.programs, prevEditions: inp.prevEditions, listings: inp.listings, newFacts: inp.newFacts,
        ai: deps.aiRun ? { match: aiMatchFrom(deps.aiRun), summarize: aiSummarizeFrom(deps.aiRun) } : undefined,
      });
      const job = await newJob({ kind: "portal_listing", admissionPeriodId: inp.admissionPeriodId, costCapMicroUsd: inp.costCapMicroUsd }, estimateMicro, "needs_review", {
        fetched: inp.listings.length, matched: rows.filter((r) => r.kind === "matched").length, queued: rows.length,
      });
      const items: ContractReviewItem[] = [];
      for (const r of rows) {
        const code = r.listing?.programCode;
        items.push(await itemFromRow(job.id, r, code ? inp.newFacts[code] : undefined, code ? inp.draftEditionIds?.[code] : undefined));
      }
      return { job, items, preview };
    },
    async matchListing(listing, programs, jobId = "adhoc") {
      const m = matchListingToProgram(listing, programs);
      return put({
        jobId, kind: "match_or_create", subject: { type: "program", id: m.programId ?? undefined, label: listing.name },
        proposed: { listing, verdict: m.verdict, confidence: m.confidence, candidates: m.candidates, evidence: m.evidence },
        diffs: [], evidence: [], anomalies: [], summary: m.verdict === "same" ? "Matches existing programme" : m.verdict === "unsure" ? "Match or create new?" : "New programme",
      });
    },
    parseSiPdf: ({ text }) => parseSiTableText(text).rows,
    matchSiRows,

    async extractPage(inp) {
      if (!deps.aiRun) return { status: "ai_not_configured", item: null, costMicroUsd: 0, error: "AI is not configured" };
      const r = await extractProgram({ ai: deps.aiRun, page: inp.page, now: deps.now?.() ?? new Date(), previousHash: inp.previousHash });
      const cost = Math.round(r.costUsd * MICRO);
      if (r.status !== "extracted" || !r.program) return { status: r.status, item: null, costMicroUsd: cost, error: r.error };
      const blocking = r.issues.filter((i) => i.severity === "error");
      const item = await put({
        jobId: inp.jobId ?? "adhoc", kind: inp.editionId ? "edition_diff" : "new_edition",
        subject: { type: "program_edition", id: inp.editionId, label: inp.label ?? inp.page.programCode },
        proposed: { programCode: inp.page.programCode, facts: r.program.facts, issues: r.issues, scholarshipsFound: r.program.scholarshipsFound, applicationSteps: r.program.applicationSteps, editorial: r.program.editorial, contentHash: r.contentHash, sourceUrl: inp.page.url },
        diffs: [], evidence: [{ url: inp.page.url, contentHash: r.contentHash }], anomalies: [],
        summary: blocking.length ? `${blocking.length} validation problem(s): ${blocking[0].message}` : "Extracted; review values against the source",
      });
      return { status: "extracted", item, costMicroUsd: cost };
    },

    async applyItem(itemId, actorId) {
      const catalog = needCatalog();
      const item = await store.getItem(itemId);
      if (!item) throw new IngestionError("NOT_FOUND", `review item ${itemId} not found`);
      if (item.status !== "approved" && item.status !== "edited") throw new IngestionError("NOT_REVIEWED", "item must be approved or edited before it is applied");
      const editionId = item.subject.id;
      const facts = (item.proposed as { facts?: ExtractedFacts } | null)?.facts;
      const sourceUrl = (item.proposed as { sourceUrl?: string } | null)?.sourceUrl ?? "https://www.universityadmissions.se";
      if (!editionId || !facts) throw new IngestionError("INVALID", "item has no target edition or facts to apply");
      const cur = await catalog.getEdition(editionId);
      if (!cur) throw new IngestionError("NOT_FOUND", `edition ${editionId} not found`);
      const patch = factsToEditionPatch(facts, sourceUrl, item.status === "edited" ? now() : undefined);
      // draft stays draft: writing values never publishes
      return catalog.upsertEdition({ ...cur.edition, ...patch, reviewStatus: "in_review" } as ProgramEdition, actorId);
    },

    async publishAllReviewed(actorId) {
      if (!actorId) throw new IngestionError("INVALID", "publish requires a human actor");
      const catalog = needCatalog();
      if (!catalog.listAllEditions) throw new IngestionError("CATALOG_UNAVAILABLE", "the catalogue cannot list editions");
      const items = await store.listItems();
      const byEdition = new Map<string, StoredItem[]>();
      for (const i of items) if (i.subject.id && i.subject.type === "program_edition") (byEdition.get(i.subject.id) ?? byEdition.set(i.subject.id, []).get(i.subject.id)!).push(i);
      const views = new Map((await catalog.listAllEditions()).map((v) => [v.edition.id, v]));
      const published: string[] = [], skipped: { editionId: string; label: string; reason: string }[] = [];
      for (const [editionId, mine] of byEdition) {
        const label = mine[0]!.subject.label;
        const v = views.get(editionId);
        const why = !v ? "the edition no longer exists"
          : v.edition.reviewStatus === "published" ? null
          : mine.some((i) => i.status === "pending") ? "still has review items pending"
          : !mine.some((i) => i.status === "approved" || i.status === "edited") ? "nothing approved"
          : v.edition.needsVerification.length ? `still needs verification: ${v.edition.needsVerification.join(", ")}`
          : null;
        if (v?.edition.reviewStatus === "published") continue; // already live, not an error
        if (why) { skipped.push({ editionId, label, reason: why }); continue; }
        try { await catalog.publishEdition(editionId, actorId); published.push(editionId); }
        catch (e) { skipped.push({ editionId, label, reason: e instanceof Error ? e.message : "publish failed" }); }
      }
      return { published, skipped };
    },

    async publishReviewed(editionId, actorId) {
      if (!actorId) throw new IngestionError("INVALID", "publish requires a human actor");
      const catalog = needCatalog();
      const mine = (await store.listItems()).filter((i) => i.subject.id === editionId);
      const pending = mine.filter((i) => i.status === "pending");
      if (pending.length) throw new IngestionError("NOT_REVIEWED", `${pending.length} review item(s) still pending for this edition`);
      if (!mine.some((i) => i.status === "approved" || i.status === "edited")) throw new IngestionError("NOT_REVIEWED", "no approved review item for this edition");
      return catalog.publishEdition(editionId, actorId);
    },
  };
}
