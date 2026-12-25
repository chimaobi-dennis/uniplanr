import { AppError, type ProgramEdition, type ProgramEditionView, type ProgramSearchFilters, type Scholarship, type ScholarshipEdition, type ScholarshipProgramLink } from "@/contracts";
import type { PrismaClient } from "@/generated/prisma/client";
import type { PortalTemplates } from "./admin-api";
import type { CatalogService, CountryRecord, EditionScholarship } from "./api";
import type { CatalogEvents } from "./events";
import {
  editionFromDb, editionToDb, isUuid, j, linkScopeFromDb, linkSourceToDb, periodFromDb, periodToDb, programFromDb, programToDb, requirementToDb,
  scholarshipEditionFromDb, scholarshipEditionToDb, scholarshipFromDb, scholarshipToDb, submissionFromDb, universityFromDb, uuidOrNull, uuidOrUndef,
  type EditionRow, type ProgramRow, type ScholarshipEditionRow, type ScholarshipRow, type UniversityRow,
} from "./mappers";
import { DEFAULT_TEMPLATES, matchesFilters, portalUrls, slugify } from "./shared";

type Db = PrismaClient;
/** A transaction client or the client itself. */
type Tx = Omit<Db, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends" | "$use">;

const EDITION_INCLUDE = { programSources: true, program: { include: { university: { include: { city: true } } } } } as const;
const SCHOLARSHIP_EDITION_INCLUDE = { scholarshipRequirement: true, scholarshipSources: true } as const;
const TEMPLATE_KINDS = { addToBasket: "addtobasket", search: "search", listingCrawl: "crawl" } as const;

const countryFromDb = (r: { code: string; name: string; continent: string | null; timezone: string | null; phoneCode: string | null; isStudyDestination: boolean }): CountryRecord =>
  ({ code: r.code, name: r.name, continent: r.continent, timezone: r.timezone, phoneCode: r.phoneCode, isStudyDestination: r.isStudyDestination });

// Sorted here, not by the database: the collation differs between Postgres installs and the pickers must not reshuffle.
const byName = (a: CountryRecord, b: CountryRecord) => a.name.localeCompare(b.name);

function mapErr(e: unknown, conflict: string): never {
  const code = (e as { code?: string } | null)?.code;
  if (code === "P2002") throw new AppError("conflict", conflict);
  if (code === "P2003") throw new AppError("validation_failed", "A referenced record does not exist");
  if (code === "P2025") throw new AppError("not_found", "Record not found");
  throw e;
}

export function createCatalogPrisma(db: Db, opts: { events?: CatalogEvents; now?: () => Date } = {}): CatalogService {
  const now = () => opts.now?.() ?? new Date();

  const toView = (r: EditionRow & { program: ProgramRow & { university: UniversityRow } }): ProgramEditionView => ({
    edition: editionFromDb(r), program: programFromDb(r.program), university: universityFromDb(r.program.university),
  });
  const loadView = async (id: string, onlyPublished: boolean): Promise<ProgramEditionView | null> => {
    if (!isUuid(id)) return null;
    const r = await db.programEdition.findFirst({ where: { id, ...(onlyPublished ? { reviewStatus: "published" } : {}) }, include: EDITION_INCLUDE });
    return r ? toView(r as never) : null;
  };
  const programSlug = async (programId: string) => (await db.program.findUnique({ where: { id: programId }, select: { slug: true } }))?.slug;

  async function ensureCountry(tx: Tx, code: string) {
    await tx.country.upsert({ where: { code }, create: { code, name: code }, update: {} });
  }
  async function writeSources(tx: Tx, editionId: string, e: ProgramEdition) {
    await tx.programSource.deleteMany({ where: { editionId } });
    const seen = new Set<string>();
    for (const s of e.sources) {
      const key = `${s.kind}|${s.source.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await tx.programSource.create({ data: { id: uuidOrUndef(s.id), editionId, kind: s.kind, url: s.source.url, contentHash: s.source.contentHash, fetchedAt: s.source.fetchedAt ? new Date(s.source.fetchedAt) : undefined } });
    }
  }
  async function recordCode(tx: Tx, e: { id: string; programId: string; programCode: string; admissionPeriodId: string | null }) {
    if (!e.programCode) return;
    const exists = await tx.programCodeHistory.findFirst({ where: { code: e.programCode, admissionPeriodId: e.admissionPeriodId, programId: e.programId } });
    if (!exists) await tx.programCodeHistory.create({ data: { code: e.programCode, programId: e.programId, editionId: e.id, admissionPeriodId: e.admissionPeriodId } });
  }

  /** Create or update one edition as draft/in_review. Never touches a published one. */
  async function saveDraft(tx: Tx, e: ProgramEdition, actorId: string, submit: boolean): Promise<string> {
    const existing = isUuid(e.id) ? await tx.programEdition.findUnique({ where: { id: e.id }, select: { id: true, reviewStatus: true, programCode: true } }) : null;
    if (existing?.reviewStatus === "published") throw new AppError("conflict", "Published editions are edited through a new draft (reopen it first).");
    const data = { ...editionToDb(e, submit && !isUuid(actorId) ? actorId : undefined), reviewStatus: submit ? ("in_review" as const) : ("draft" as const) };
    const submission = submit ? { submittedBy: uuidOrNull(actorId), submittedAt: now() } : {};
    let id: string;
    try {
      if (existing) {
        await tx.programEdition.update({ where: { id: existing.id }, data: { ...data, ...submission, requirements: data.requirements, portal: data.portal } });
        id = existing.id;
      } else {
        const created = await tx.programEdition.create({ data: { ...data, ...submission, id: uuidOrUndef(e.id), createdBy: uuidOrNull(actorId) } });
        id = created.id;
      }
    } catch (err) { mapErr(err, "This programme already has an edition for that year and intake, or the programme code is taken in that period"); }
    await writeSources(tx, id, e);
    await recordCode(tx, { id, programId: e.programId, programCode: e.programCode, admissionPeriodId: uuidOrNull(e.admissionPeriodId) });
    return id;
  }

  // Offset pagination in the database, in a fixed order (university, programme, newest year, id as the tie-break so pages never overlap).
  const SEARCH_ORDER = [{ program: { university: { name: "asc" } } }, { program: { name: "asc" } }, { academicYear: "desc" }, { id: "asc" }] as const;
  /** LIKE wildcards in user text are matched literally. */
  const literal = (s: string) => s.replace(/[\\%_]/g, "\\$&");

  const search = async (filters: ProgramSearchFilters, page?: { cursor?: string; limit?: number }) => {
    const limit = Math.max(0, Math.floor(page?.limit ?? 50));
    const start = Math.max(0, Math.floor(page?.cursor ? Number(page.cursor) || 0 : 0));
    // The database has no "secondary" level (it is stored as "other" and read back as "other"), so that filter never matches.
    if (filters.level === "secondary") return { items: [], nextCursor: null, total: 0 };
    const tuitionCap = filters.tuitionMaxMinor !== undefined && !!filters.currency;
    const where = {
      reviewStatus: "published" as const,
      ...(filters.status ? { status: { in: filters.status } } : {}),
      ...(filters.intakeTerm ? { intakeTerm: filters.intakeTerm } : {}),
      ...(filters.academicYear ? { academicYear: filters.academicYear } : {}),
      ...(filters.hasScholarship ? { scholarshipProgramLinks: { some: { status: "confirmed" as const, scholarshipEdition: { reviewStatus: "published" as const } } } } : {}),
      // Amount only: an edition without a total passes. The currency is checked below (it can live in field_meta).
      ...(tuitionCap ? { OR: [{ tuitionTotal: null }, { tuitionTotal: { lte: filters.tuitionMaxMinor! / 100 } }] } : {}),
      program: {
        ...(filters.fields ? { fields: { hasSome: filters.fields } } : {}),
        ...(filters.level ? { level: filters.level === "phd" ? "doctoral" : filters.level } : {}),
        ...(filters.language ? { language: filters.language } : {}),
        ...(filters.universityIds ? { universityId: { in: filters.universityIds.filter(isUuid) } } : {}),
        ...(filters.durationMaxMonths ? { durationMonths: { lte: filters.durationMaxMonths } } : {}),
        ...(filters.city ? { university: { city: { name: { equals: literal(filters.city), mode: "insensitive" as const } } } } : {}),
        ...(filters.text ? { OR: [{ name: { contains: literal(filters.text), mode: "insensitive" as const } }, { university: { name: { contains: literal(filters.text), mode: "insensitive" as const } } }] } : {}),
      },
    };
    const pageOf = (rows: unknown[], total: number) => ({ items: rows.map((r) => toView(r as never)), nextCursor: start + limit < total ? String(start + limit) : null, total });

    // Three filters read values the database cannot compare as stored: the programme's FIRST field (an array position), the tuition
    // currency (field_meta JSON, then the column, then SEK) and the application deadline (deadline_rounds JSON, then the column).
    // For those, only the few columns needed are read for the rows that already pass every other filter; the page itself is loaded by id.
    const residual: ProgramSearchFilters = {
      ...(filters.fields ? { fields: filters.fields } : {}),
      ...(tuitionCap ? { tuitionMaxMinor: filters.tuitionMaxMinor, currency: filters.currency } : {}),
      ...(filters.deadlineWithinDays ? { deadlineWithinDays: filters.deadlineWithinDays } : {}),
    };
    if (Object.keys(residual).length) {
      const light = await db.programEdition.findMany({
        where: where as never, orderBy: SEARCH_ORDER as never,
        select: { id: true, tuitionCurrency: true, tuitionTotal: true, fieldMeta: true, deadlineRounds: true, applicationDeadline: true, documentsDeadline: true, deadlineTz: true, program: { select: { fields: true } } },
      });
      // editionFromDb/matchesFilters only read the selected columns for these three filters, so the rules stay in one place.
      const ids = light.filter((r) => matchesFilters({ edition: editionFromDb(r as never), program: { field: r.program.fields[0] ?? "other" } } as never, residual)).map((r) => r.id);
      const pageIds = ids.slice(start, start + limit);
      const rows = pageIds.length ? await db.programEdition.findMany({ where: { id: { in: pageIds } }, include: EDITION_INCLUDE }) : [];
      const at = new Map(pageIds.map((id, i) => [id, i]));
      return pageOf(rows.sort((a, b) => at.get(a.id)! - at.get(b.id)!), ids.length);
    }
    const [total, rows] = await Promise.all([
      db.programEdition.count({ where: where as never }),
      db.programEdition.findMany({ where: where as never, include: EDITION_INCLUDE, orderBy: SEARCH_ORDER as never, skip: start, take: limit }),
    ]);
    return pageOf(rows, total);
  };

  const publishedScholarshipWhere = { reviewStatus: "published" as const, status: { not: "archived" as const } };
  const sEdition = (r: unknown) => scholarshipEditionFromDb(r as ScholarshipEditionRow);

  type LinkRow = { scholarshipEditionId: string; programEditionId: string; source: string; sourcePage: number | null; sourceId: string | null };
  /** One query for all the sources the links point at (source_id has no relation in the schema, so it cannot be an include). */
  async function linksFromDb(links: LinkRow[]): Promise<ScholarshipProgramLink[]> {
    const ids = [...new Set(links.map((l) => l.sourceId).filter((id): id is string => !!id))];
    const sources = ids.length ? await db.scholarshipSource.findMany({ where: { id: { in: ids } }, select: { id: true, url: true, quote: true, contentHash: true } }) : [];
    const byId = new Map(sources.map((s) => [s.id, s]));
    return links.map((l) => {
      const src = l.sourceId ? byId.get(l.sourceId) : undefined;
      return {
        scholarshipEditionId: l.scholarshipEditionId, programEditionId: l.programEditionId, scope: linkScopeFromDb(l.source),
        source: { url: src?.url ?? "about:blank", quote: src?.quote ?? undefined, page: l.sourcePage ?? undefined, contentHash: src?.contentHash ?? undefined },
      };
    });
  }

  const svc: CatalogService = {
    // ───────── public reads
    async getUniversity(id) {
      if (!isUuid(id)) return null;
      const r = await db.university.findUnique({ where: { id }, include: { city: true } });
      return r ? universityFromDb(r as never) : null;
    },
    async getProgramBySlug(slug) {
      const r = await db.program.findUnique({ where: { slug } });
      if (!r) return null;
      const target = r.mergedIntoId ? await db.program.findUnique({ where: { id: r.mergedIntoId } }) : r;
      return target ? programFromDb(target as never) : null;
    },
    getEdition: (id) => loadView(id, true),
    async resolveEdition(key) {
      const bySlug = await svc.getProgramBySlug(key);
      let programId = bySlug?.id;
      if (!programId) {
        const direct = await db.programEdition.findFirst({ where: { programCode: key, reviewStatus: "published" }, include: EDITION_INCLUDE, orderBy: { academicYear: "desc" } });
        if (direct) return toView(direct as never);
        programId = (await db.programCodeHistory.findFirst({ where: { code: key } }))?.programId;
      }
      if (!programId) return null;
      const e = await db.programEdition.findFirst({ where: { programId, reviewStatus: "published" }, include: EDITION_INCLUDE, orderBy: [{ academicYear: "desc" }, { createdAt: "desc" }] });
      return e ? toView(e as never) : null;
    },
    searchEditions: search,
    async listCountries() { return (await db.country.findMany()).map(countryFromDb).sort(byName); },
    async listStudyDestinations() { return (await db.country.findMany({ where: { isStudyDestination: true } })).map(countryFromDb).sort(byName); },
    async saveCountry(c) {
      const data = { name: c.name, continent: c.continent, timezone: c.timezone, phoneCode: c.phoneCode, isStudyDestination: c.isStudyDestination };
      return countryFromDb(await db.country.upsert({ where: { code: c.code }, create: { code: c.code, ...data }, update: data }));
    },
    async listUniversities() {
      const rows = await db.university.findMany({ where: { status: "active" }, include: { city: true }, orderBy: { name: "asc" } });
      return rows.map((r) => universityFromDb(r as never));
    },
    async listEditionsForProgram(programId) {
      if (!isUuid(programId)) return [];
      const rows = await db.programEdition.findMany({ where: { programId, reviewStatus: "published" }, include: { programSources: true }, orderBy: { academicYear: "asc" } });
      return rows.map((r) => editionFromDb(r as never));
    },
    async listScholarshipsForEdition(editionId): Promise<EditionScholarship[]> {
      if (!isUuid(editionId)) return [];
      const links = await db.scholarshipProgramLink.findMany({
        where: { programEditionId: editionId, status: "confirmed", scholarshipEdition: publishedScholarshipWhere },
        include: { scholarshipEdition: { include: { ...SCHOLARSHIP_EDITION_INCLUDE, scholarship: { include: { scholarshipEditions: { select: { fieldMeta: true } } } } } } },
      });
      const mapped = await linksFromDb(links);
      return links.map((l, i) => ({ scholarship: scholarshipFromDb(l.scholarshipEdition.scholarship as never), edition: sEdition(l.scholarshipEdition), link: mapped[i]! }));
    },
    async getScholarshipEdition(id) {
      if (!isUuid(id)) return null;
      const r = await db.scholarshipEdition.findFirst({ where: { id, ...publishedScholarshipWhere }, include: { ...SCHOLARSHIP_EDITION_INCLUDE, scholarship: { include: { scholarshipEditions: { select: { fieldMeta: true } } } } } });
      return r ? { scholarship: scholarshipFromDb(r.scholarship as never), edition: sEdition(r) } : null;
    },
    async listScholarships() {
      const rows = await db.scholarship.findMany({ where: { scholarshipEditions: { some: publishedScholarshipWhere } }, include: { scholarshipEditions: { select: { fieldMeta: true } } }, orderBy: { name: "asc" } });
      return rows.map((r) => scholarshipFromDb(r as never));
    },
    async listScholarshipEditions() {
      const rows = await db.scholarshipEdition.findMany({ where: publishedScholarshipWhere, include: SCHOLARSHIP_EDITION_INCLUDE, orderBy: { cycleYear: "desc" } });
      return rows.map(sEdition);
    },
    async listScholarshipLinks(f) {
      const rows = await db.scholarshipProgramLink.findMany({
        where: {
          status: "confirmed", scholarshipEdition: publishedScholarshipWhere,
          ...(f?.programEditionId ? { programEditionId: isUuid(f.programEditionId) ? f.programEditionId : "00000000-0000-0000-0000-000000000000" } : {}),
          ...(f?.scholarshipEditionId ? { scholarshipEditionId: isUuid(f.scholarshipEditionId) ? f.scholarshipEditionId : "00000000-0000-0000-0000-000000000000" } : {}),
        },
      });
      return linksFromDb(rows);
    },
    async listAdmissionPeriods() {
      const rows = await db.admissionPeriod.findMany({ orderBy: [{ academicYear: "desc" }, { term: "asc" }] });
      return rows.map((r) => periodFromDb(r as never));
    },
    async buildPortalUrls(id) {
      if (!isUuid(id)) return null;
      const r = await db.programEdition.findUnique({ where: { id } });
      return r ? portalUrls(await svc.getPortalTemplates(), editionFromDb(r as never)) : null;
    },
    async upsertEdition(e, actorId) {
      const existing = isUuid(e.id) ? await db.programEdition.findUnique({ where: { id: e.id }, select: { reviewStatus: true } }) : null;
      if (existing?.reviewStatus === "published") throw new AppError("conflict", "Published editions cannot be overwritten; create a new draft.");
      return svc.saveEditionDraft({ ...e, reviewStatus: "draft" }, actorId);
    },
    async publishEdition(id, actorId) {
      if (!isUuid(id)) throw new AppError("not_found", "Edition not found");
      const cur = await db.programEdition.findUnique({ where: { id }, select: { id: true, programId: true } });
      if (!cur) throw new AppError("not_found", "Edition not found");
      const t = now();
      await db.programEdition.update({ where: { id }, data: { reviewStatus: "published", publishedAt: t, verifiedAt: t, verifiedBy: uuidOrNull(actorId), reviewedBy: uuidOrNull(actorId), reviewedAt: t, needsVerification: [] } });
      const v = await loadView(id, false);
      await opts.events?.emitPublished(id, v?.program.slug, actorId);
      return v!.edition;
    },
    async archiveScholarshipEdition(id) {
      if (!isUuid(id)) return;
      await db.scholarshipEdition.updateMany({ where: { id }, data: { status: "archived" } });
    },

    // ───────── admin
    async listAllUniversities() {
      const rows = await db.university.findMany({ include: { city: true }, orderBy: { name: "asc" } });
      return rows.map((r) => universityFromDb(r as never));
    },
    async saveUniversity(u) {
      const slug = u.slug || slugify(u.name);
      try {
        return await db.$transaction(async (tx) => {
          if (u.universityCode) {
            const dup = await tx.university.findFirst({ where: { universityCode: u.universityCode, ...(isUuid(u.id) ? { id: { not: u.id } } : {}) }, select: { name: true } });
            if (dup) throw new AppError("conflict", `University code ${u.universityCode} is already used by ${dup.name}`);
          }
          await ensureCountry(tx, u.country);
          let cityId: string | null = null;
          if (u.city) {
            const city = await tx.city.upsert({ where: { slug: `${u.country.toLowerCase()}-${slugify(u.city)}` }, create: { slug: `${u.country.toLowerCase()}-${slugify(u.city)}`, name: u.city, countryCode: u.country }, update: {} });
            cityId = city.id;
          }
          const data = {
            slug, name: u.name, universityCode: u.universityCode ?? null, countryCode: u.country, cityId, timezone: u.timeZone, websiteUrl: u.website ?? null,
            ranking: u.ranking ?? null, partnership: u.partnership, status: u.status,
          };
          const existing = isUuid(u.id) ? await tx.university.findUnique({ where: { id: u.id }, select: { id: true } }) : null;
          const r = existing
            ? await tx.university.update({ where: { id: existing.id }, data, include: { city: true } })
            : await tx.university.create({ data: { ...data, id: uuidOrUndef(u.id) }, include: { city: true } });
          return universityFromDb(r as never);
        });
      } catch (err) { if (err instanceof AppError) throw err; mapErr(err, `University slug or code is already used (${slug}${u.universityCode ? `, ${u.universityCode}` : ""})`); }
    },
    async mergeUniversities(keepId, dropId) {
      if (keepId === dropId || !isUuid(keepId) || !isUuid(dropId)) throw new AppError("not_found", "Universities not found");
      return db.$transaction(async (tx) => {
        const [keep, drop] = await Promise.all([tx.university.findUnique({ where: { id: keepId } }), tx.university.findUnique({ where: { id: dropId } })]);
        if (!keep || !drop) throw new AppError("not_found", "Universities not found");
        const moved = (await tx.program.updateMany({ where: { universityId: dropId }, data: { universityId: keepId } })).count;
        await tx.scholarship.updateMany({ where: { universityId: dropId }, data: { universityId: keepId } });
        await tx.university.update({ where: { id: dropId }, data: { status: "inactive", partnership: false } });
        return { moved };
      });
    },
    async listPrograms() {
      const rows = await db.program.findMany({ where: { mergedIntoId: null }, orderBy: { name: "asc" } });
      return rows.map((r) => programFromDb(r as never));
    },
    async saveProgram(p) {
      const data = programToDb(p);
      try {
        const existing = isUuid(p.id) ? await db.program.findUnique({ where: { id: p.id }, select: { id: true } }) : null;
        const discontinuedAt = p.status === "discontinued" ? now() : null;
        const r = existing
          ? await db.program.update({ where: { id: existing.id }, data: { ...data, discontinuedAt } })
          : await db.program.create({ data: { ...data, id: uuidOrUndef(p.id), discontinuedAt } });
        return programFromDb(r as never);
      } catch (err) { mapErr(err, `Slug ${p.slug} is already used`); }
    },
    async mergePrograms(keepId, dropId) {
      if (keepId === dropId || !isUuid(keepId) || !isUuid(dropId)) throw new AppError("not_found", "Programmes not found");
      return db.$transaction(async (tx) => {
        const [keep, drop] = await Promise.all([tx.program.findUnique({ where: { id: keepId } }), tx.program.findUnique({ where: { id: dropId } })]);
        if (!keep || !drop) throw new AppError("not_found", "Programmes not found");
        let editionsMoved = 0;
        try { editionsMoved = (await tx.programEdition.updateMany({ where: { programId: dropId }, data: { programId: keepId } })).count; }
        catch (err) { mapErr(err, "Both programmes have an edition for the same year and intake; resolve those first"); }
        await tx.programCodeHistory.updateMany({ where: { programId: dropId }, data: { programId: keepId } });
        await tx.program.update({ where: { id: dropId }, data: { mergedIntoId: keepId, discontinuedAt: now() } });
        return { editionsMoved, redirectSlug: drop.slug };
      });
    },
    async listAllEditions() {
      const rows = await db.programEdition.findMany({ include: EDITION_INCLUDE, orderBy: [{ academicYear: "desc" }, { createdAt: "desc" }] });
      return rows.map((r) => toView(r as never));
    },
    async getEditionAdmin(id) {
      if (!isUuid(id)) return null;
      const r = await db.programEdition.findUnique({ where: { id }, include: EDITION_INCLUDE });
      return r ? { view: toView(r as never), submission: submissionFromDb(r as never) } : null;
    },
    async saveEditionDraft(e, actorId, o = {}) {
      const id = await db.$transaction((tx) => saveDraft(tx, e, actorId, !!o.submit));
      return (await loadView(id, false))!.edition;
    },
    async saveEditionDrafts(editions, actorId) {
      let n = 0;
      await db.$transaction(async (tx) => {
        for (const e of editions) {
          const ex = isUuid(e.id) ? await tx.programEdition.findUnique({ where: { id: e.id }, select: { reviewStatus: true } }) : null;
          if (ex?.reviewStatus === "published") continue;
          await saveDraft(tx, { ...e, reviewStatus: "draft" }, actorId, false);
          n++;
        }
      });
      return n;
    },
    async sendBackEdition(id, actorId, note) {
      if (!isUuid(id)) throw new AppError("not_found", "Edition not found");
      try { await db.programEdition.update({ where: { id }, data: { reviewStatus: "draft", reviewedBy: uuidOrNull(actorId), reviewedAt: now(), reviewNote: note ?? null } }); }
      catch (err) { mapErr(err, "conflict"); }
      return (await loadView(id, false))!.edition;
    },
    async setEditionStatus(id, status) {
      if (!isUuid(id)) throw new AppError("not_found", "Edition not found");
      try { await db.programEdition.update({ where: { id }, data: { status } }); } catch (err) { mapErr(err, "conflict"); }
      return (await loadView(id, false))!.edition;
    },
    async listCodeHistory(programId) {
      if (!isUuid(programId)) return [];
      const rows = await db.programCodeHistory.findMany({ where: { programId }, orderBy: { createdAt: "asc" } });
      return rows.map((r) => ({ programId: r.programId, code: r.code, editionId: r.editionId ?? undefined, admissionPeriodId: r.admissionPeriodId ?? undefined }));
    },
    async saveAdmissionPeriod(p) {
      const data = periodToDb(p);
      try {
        const existing = isUuid(p.id) ? await db.admissionPeriod.findUnique({ where: { id: p.id }, select: { id: true } }) : null;
        const r = existing ? await db.admissionPeriod.update({ where: { id: existing.id }, data }) : await db.admissionPeriod.create({ data: { ...data, id: uuidOrUndef(p.id) } });
        return periodFromDb(r as never);
      } catch (err) { mapErr(err, `Period code ${p.portalPeriodCode} or id ${p.portalPeriodId} is already used`); }
    },
    async getPortalTemplates() {
      const rows = await db.portalUrlTemplate.findMany({ where: { active: true, system: "universityadmissions" }, orderBy: { version: "desc" } });
      const pick = (kind: string) => rows.find((r) => r.kind === kind)?.template;
      return {
        addToBasket: pick("addtobasket") ?? DEFAULT_TEMPLATES.addToBasket, search: pick("search") ?? DEFAULT_TEMPLATES.search, listingCrawl: pick("crawl") ?? DEFAULT_TEMPLATES.listingCrawl,
        version: rows[0]?.version ?? DEFAULT_TEMPLATES.version,
      } satisfies PortalTemplates;
    },
    async savePortalTemplates(t, actorId) {
      const cur = await svc.getPortalTemplates();
      const version = cur.version + 1;
      await db.$transaction(async (tx) => {
        await tx.portalUrlTemplate.updateMany({ where: { system: "universityadmissions", active: true }, data: { active: false } });
        for (const [key, kind] of Object.entries(TEMPLATE_KINDS) as [keyof typeof TEMPLATE_KINDS, string][]) {
          await tx.portalUrlTemplate.create({ data: { system: "universityadmissions", kind, template: t[key], version, active: true, createdBy: uuidOrNull(actorId) } });
        }
      });
      return { ...t, version };
    },
    async setSiEligible(ids, eligible) {
      const valid = ids.filter(isUuid);
      return valid.length ? (await db.programEdition.updateMany({ where: { id: { in: valid } }, data: { siEligible: eligible } })).count : 0;
    },
    async setLinkHealth(editionId, health) {
      if (!isUuid(editionId)) throw new AppError("not_found", "Edition not found");
      try { await db.programEdition.update({ where: { id: editionId }, data: { linkHealth: health, linkCheckedAt: now() } }); } catch (err) { mapErr(err, "conflict"); }
    },
    async listAllScholarships() {
      const rows = await db.scholarship.findMany({ include: { scholarshipEditions: { include: SCHOLARSHIP_EDITION_INCLUDE, orderBy: { cycleYear: "desc" } } }, orderBy: { name: "asc" } });
      return rows.map((r) => ({ scholarship: scholarshipFromDb(r as never), editions: r.scholarshipEditions.map(sEdition) }));
    },
    async getScholarshipEditionAdmin(id) {
      if (!isUuid(id)) return null;
      const r = await db.scholarshipEdition.findUnique({ where: { id }, include: { ...SCHOLARSHIP_EDITION_INCLUDE, scholarship: { include: { scholarshipEditions: { select: { fieldMeta: true } } } } } });
      return r ? { scholarship: scholarshipFromDb(r.scholarship as never), edition: sEdition(r) } : null;
    },
    async saveScholarship(sc, ed) {
      try {
        const id = await db.$transaction(async (tx) => {
          const sData = scholarshipToDb(sc);
          const sExisting = isUuid(sc.id) ? await tx.scholarship.findUnique({ where: { id: sc.id }, select: { id: true } }) : null;
          const s = sExisting ? await tx.scholarship.update({ where: { id: sExisting.id }, data: sData }) : await tx.scholarship.create({ data: { ...sData, id: uuidOrUndef(sc.id) } });
          const eExisting = isUuid(ed.id) ? await tx.scholarshipEdition.findUnique({ where: { id: ed.id }, select: { id: true, reviewStatus: true } }) : null;
          if (eExisting?.reviewStatus === "published") throw new AppError("conflict", "Published scholarship editions are changed through a new draft.");
          const data = { ...scholarshipEditionToDb(ed, sc.funderMission), scholarshipId: s.id, reviewStatus: "draft" as const, status: "expected" as const };
          const e = eExisting ? await tx.scholarshipEdition.update({ where: { id: eExisting.id }, data }) : await tx.scholarshipEdition.create({ data: { ...data, id: uuidOrUndef(ed.id) } });
          const req = requirementToDb(ed);
          await tx.scholarshipRequirement.upsert({ where: { scholarshipEditionId: e.id }, create: { ...req, scholarshipEditionId: e.id }, update: req });
          await tx.scholarshipSource.deleteMany({ where: { scholarshipEditionId: e.id } });
          for (const src of ed.sources) await tx.scholarshipSource.create({ data: { scholarshipEditionId: e.id, kind: "scholarship_page", url: src.url, quote: src.quote, contentHash: src.contentHash, fetchedAt: src.fetchedAt ? new Date(src.fetchedAt) : undefined } });
          return e.id;
        });
        return (await svc.getScholarshipEditionAdmin(id))!.edition;
      } catch (err) { if (err instanceof AppError) throw err; mapErr(err, "A scholarship with this slug, or an edition for this cycle, already exists"); }
    },
    async publishScholarshipEdition(id) {
      if (!isUuid(id)) throw new AppError("not_found", "Scholarship edition not found");
      const t = now();
      try { await db.scholarshipEdition.update({ where: { id }, data: { reviewStatus: "published", status: "open", publishedAt: t, verifiedAt: t } }); } catch (err) { mapErr(err, "conflict"); }
      return (await svc.getScholarshipEditionAdmin(id))!.edition;
    },
    async addScholarshipLinks(links, actorId) {
      let added = 0;
      await db.$transaction(async (tx) => {
        for (const l of links) {
          if (!l.source?.url) throw new AppError("validation_failed", "Every programme link needs a source");
          if (!isUuid(l.scholarshipEditionId) || !isUuid(l.programEditionId)) throw new AppError("not_found", "Scholarship or programme edition not found");
          const exists = await tx.scholarshipProgramLink.findUnique({ where: { scholarshipEditionId_programEditionId: { scholarshipEditionId: l.scholarshipEditionId, programEditionId: l.programEditionId } } });
          if (exists) continue;
          const src = (await tx.scholarshipSource.findFirst({ where: { scholarshipEditionId: l.scholarshipEditionId, url: l.source.url } }))
            ?? await tx.scholarshipSource.create({ data: { scholarshipEditionId: l.scholarshipEditionId, kind: "scholarship_page", url: l.source.url, quote: l.source.quote, contentHash: l.source.contentHash } });
          await tx.scholarshipProgramLink.create({ data: { scholarshipEditionId: l.scholarshipEditionId, programEditionId: l.programEditionId, source: linkSourceToDb(l.scope), sourceId: src.id, sourcePage: l.source.page, createdBy: uuidOrNull(actorId) } });
          added++;
        }
      });
      return added;
    },
    async listLinks(id) {
      if (!isUuid(id)) return [];
      const rows = await db.scholarshipProgramLink.findMany({ where: { scholarshipEditionId: id } });
      return linksFromDb(rows);
    },
  };
  void j;
  return svc;
}
export type { Scholarship, ScholarshipEdition };
