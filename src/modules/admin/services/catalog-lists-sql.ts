/**
 * The admin catalogue lists on the real database: filter, count and page in SQL so a list page reads one page of rows, not the catalogue.
 * Read-only. Enums are compared as text, so an unknown filter value matches nothing instead of failing the query.
 */
import type { Sql } from "../sql-audit";
import { clampPage, type CatalogLists, type EditionListRow, type MergeImpact, type Paged, type Paging, type ProgrammeListRow, type UniversityListRow } from "./catalog-lists";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEVEL: Record<string, string> = { doctoral: "phd" };
type R = Record<string, unknown>;
const text = (v: unknown) => (v == null || v === "" ? undefined : String(v));
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : undefined);
/** Escapes LIKE wildcards so a search for "50%" looks for those characters. */
const like = (s: string) => `%${s.trim().toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;

class Where {
  private w: string[] = []; readonly v: unknown[] = [];
  /** `cond` uses `?` for the value; one value may be used several times. */
  add(cond: string, val: unknown) { this.v.push(val); this.w.push(cond.replaceAll("?", `$${this.v.length}`)); return this; }
  raw(cond: string) { this.w.push(cond); return this; }
  get sql() { return this.w.length ? `WHERE ${this.w.join(" AND ")}` : ""; }
}

export function createSqlCatalogLists(db: Sql): CatalogLists {
  const q = <X = R>(sql: string, ...v: unknown[]) => db.$queryRawUnsafe<X[]>(sql, ...v);

  /** Count first, then the one page that exists (a page past the end becomes the last page). */
  async function page<T>(from: string, w: Where, select: string, orderBy: string, p: Paging, map: (r: R) => T): Promise<Paged<T>> {
    const total = Number((await q<{ n: unknown }>(`SELECT count(*) AS n ${from} ${w.sql}`, ...w.v))[0]?.n ?? 0);
    const { page: cur, pages, skip } = clampPage(total, p);
    const rows = total ? await q(`SELECT ${select} ${from} ${w.sql} ORDER BY ${orderBy} LIMIT ${Number(p.pageSize)} OFFSET ${Number(skip)}`, ...w.v) : [];
    return { items: rows.map(map), total, page: cur, pageSize: p.pageSize, pages };
  }

  return {
    editions(f, p) {
      const w = new Where();
      if (f.status) w.add("e.status::text = ?", f.status);
      if (f.review) w.add("e.review_status::text = ?", f.review);
      if (f.q?.trim()) w.add("(lower(p.name) LIKE ? OR lower(COALESCE(e.program_code, '')) LIKE ? OR lower(u.name) LIKE ?)", like(f.q));
      if (f.ownOrPublishedFor) w.add("(e.review_status::text = 'published' OR e.submitted_by::text = ? OR e.field_meta->>'submittedByRaw' = ?)", f.ownOrPublishedFor);
      return page<EditionListRow>(
        "FROM program_edition e JOIN program p ON p.id = e.program_id JOIN university u ON u.id = p.university_id", w,
        `e.id::text AS id, p.name AS program_name, u.name AS university_name, e.program_code, e.intake_term::text AS intake_term, e.academic_year,
         e.status::text AS status, e.review_status::text AS review_status, e.deadline_rounds->'application'->>'at' AS round_at, e.application_deadline`,
        "e.academic_year DESC, e.created_at DESC, e.id", p,
        (r) => ({
          id: String(r.id), programName: String(r.program_name), universityName: String(r.university_name), programCode: text(r.program_code), intakeTerm: String(r.intake_term),
          academicYear: Number(r.academic_year), status: String(r.status), reviewStatus: String(r.review_status), applicationDeadline: text(r.round_at) ?? iso(r.application_deadline),
        }),
      );
    },
    programmes(f, p) {
      const w = new Where().raw("p.merged_into_id IS NULL");
      if (f.q?.trim()) w.add("(lower(p.name) LIKE ? OR lower(p.slug) LIKE ? OR lower(u.name) LIKE ?)", like(f.q));
      return page<ProgrammeListRow>(
        "FROM program p JOIN university u ON u.id = p.university_id", w,
        "p.id::text AS id, p.name, p.slug, u.name AS university_name, p.level::text AS level, COALESCE(p.fields[1], 'other') AS field, (p.discontinued_at IS NOT NULL) AS discontinued",
        "p.name, p.id", p,
        (r) => ({ id: String(r.id), name: String(r.name), slug: String(r.slug), universityName: String(r.university_name), level: LEVEL[String(r.level)] ?? String(r.level), field: String(r.field), status: r.discontinued ? "discontinued" : "active" }),
      );
    },
    universities(f, p) {
      const w = new Where();
      if (f.q?.trim()) w.add("(lower(u.name) LIKE ? OR lower(COALESCE(u.university_code, '')) LIKE ? OR lower(COALESCE(c.name, '')) LIKE ?)", like(f.q));
      return page<UniversityListRow>(
        "FROM university u LEFT JOIN city c ON c.id = u.city_id", w,
        `u.id::text AS id, u.name, u.university_code, c.name AS city, u.ranking, u.partnership, u.status::text AS status,
         (SELECT count(*) FROM program p WHERE p.university_id = u.id AND p.merged_into_id IS NULL) AS programmes`,
        "u.name, u.id", p,
        (r) => ({ id: String(r.id), name: String(r.name), universityCode: text(r.university_code), city: text(r.city), ranking: r.ranking == null ? undefined : Number(r.ranking), partnership: !!r.partnership, status: String(r.status), programmes: Number(r.programmes ?? 0) }),
      );
    },
    async universityOptions() {
      return (await q("SELECT id::text AS id, name FROM university ORDER BY name, id")).map((r) => ({ id: String(r.id), name: String(r.name) }));
    },
    async unpublishedEditionCount() {
      return Number((await q("SELECT count(*) AS n FROM program_edition WHERE review_status::text <> 'published'"))[0]?.n ?? 0);
    },
    async programmeMergeImpact(keepId, dropId): Promise<MergeImpact | null> {
      if (keepId === dropId || !UUID.test(keepId) || !UUID.test(dropId)) return null;
      const rows = await q(
        `SELECT p.id::text AS id, p.name, p.slug, u.name AS university_name, (SELECT count(*) FROM program_edition e WHERE e.program_id = p.id) AS editions
         FROM program p JOIN university u ON u.id = p.university_id WHERE p.id IN ($1::uuid, $2::uuid)`, keepId, dropId);
      const keep = rows.find((r) => r.id === keepId.toLowerCase()), drop = rows.find((r) => r.id === dropId.toLowerCase());
      if (!keep || !drop) return null;
      const side = (r: R) => ({ id: String(r.id), name: String(r.name), detail: `${r.slug} · ${r.university_name}` });
      return { keep: side(keep), drop: side(drop), moving: Number(drop.editions ?? 0) };
    },
    async universityMergeImpact(keepId, dropId): Promise<MergeImpact | null> {
      if (keepId === dropId || !UUID.test(keepId) || !UUID.test(dropId)) return null;
      const rows = await q(
        `SELECT u.id::text AS id, u.name, u.university_code, c.name AS city, (SELECT count(*) FROM program p WHERE p.university_id = u.id) AS programmes
         FROM university u LEFT JOIN city c ON c.id = u.city_id WHERE u.id IN ($1::uuid, $2::uuid)`, keepId, dropId);
      const keep = rows.find((r) => r.id === keepId.toLowerCase()), drop = rows.find((r) => r.id === dropId.toLowerCase());
      if (!keep || !drop) return null;
      const side = (r: R) => ({ id: String(r.id), name: String(r.name), detail: [r.university_code, r.city].filter(Boolean).join(" · ") || undefined });
      return { keep: side(keep), drop: side(drop), moving: Number(drop.programmes ?? 0) };
    },
  };
}
