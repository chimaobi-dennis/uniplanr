import type { ProgramEditionView } from "@/contracts";

export const PAGE_SIZE = 12;

export interface CatalogQuery {
  q?: string;
  fields: string[];
  city?: string;
  university?: string; // university slug-less id
  level?: string;
  language?: string;
  intake?: "autumn" | "spring";
  /** Max total tuition in major units (SEK). */
  tuitionMax?: number;
  /** Max programme duration in months. */
  durationMax?: number;
  /** Application deadline within N days from now. */
  deadlineDays?: number;
  scholarship: boolean;
  sort: "deadline" | "name" | "tuition";
  page: number;
}

type Raw = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const num = (v: string | string[] | undefined): number | undefined => {
  const n = Number(one(v));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export function parseQuery(raw: Raw): CatalogQuery {
  const fieldRaw = raw.field;
  const fields = (Array.isArray(fieldRaw) ? fieldRaw : fieldRaw ? [fieldRaw] : []).flatMap((f) => f.split(",")).map((f) => f.trim()).filter(Boolean);
  const intake = one(raw.intake);
  const sort = one(raw.sort);
  return {
    q: one(raw.q),
    fields,
    city: one(raw.city),
    university: one(raw.university),
    level: one(raw.level),
    language: one(raw.language),
    intake: intake === "autumn" || intake === "spring" ? intake : undefined,
    tuitionMax: num(raw.tuitionMax),
    durationMax: num(raw.durationMax),
    deadlineDays: num(raw.deadlineDays),
    scholarship: one(raw.scholarship) === "1",
    sort: sort === "name" || sort === "tuition" ? sort : "deadline",
    page: Math.max(1, Math.floor(num(raw.page) ?? 1)),
  };
}

/** Query back to a URL search string; omits defaults so canonical URLs stay clean. */
export function toSearchString(q: Partial<CatalogQuery>, overrides: Partial<CatalogQuery> = {}): string {
  const m = { ...q, ...overrides };
  const p = new URLSearchParams();
  if (m.q) p.set("q", m.q);
  for (const f of m.fields ?? []) p.append("field", f);
  if (m.city) p.set("city", m.city);
  if (m.university) p.set("university", m.university);
  if (m.level) p.set("level", m.level);
  if (m.language) p.set("language", m.language);
  if (m.intake) p.set("intake", m.intake);
  if (m.tuitionMax) p.set("tuitionMax", String(m.tuitionMax));
  if (m.durationMax) p.set("durationMax", String(m.durationMax));
  if (m.deadlineDays) p.set("deadlineDays", String(m.deadlineDays));
  if (m.scholarship) p.set("scholarship", "1");
  if (m.sort && m.sort !== "deadline") p.set("sort", m.sort);
  if (m.page && m.page > 1) p.set("page", String(m.page));
  const s = p.toString();
  return s ? `?${s}` : "";
}

const RANK: Record<string, number> = { open: 0, expected: 1, closed: 2, archived: 3 };

/** One current edition per programme: open > expected > closed > archived, then newest year/term. */
export function pickCurrent(views: ProgramEditionView[]): ProgramEditionView[] {
  const best = new Map<string, ProgramEditionView>();
  for (const v of views) {
    const cur = best.get(v.program.id);
    if (!cur || compareEditions(v, cur) < 0) best.set(v.program.id, v);
  }
  return [...best.values()];
}
function compareEditions(a: ProgramEditionView, b: ProgramEditionView): number {
  const r = RANK[a.edition.status] - RANK[b.edition.status];
  if (r !== 0) return r;
  if (a.edition.academicYear !== b.edition.academicYear) return b.edition.academicYear - a.edition.academicYear;
  return (b.edition.intakeTerm === "autumn" ? 1 : 0) - (a.edition.intakeTerm === "autumn" ? 1 : 0);
}

export function editionsOfProgram(all: ProgramEditionView[], programId: string): ProgramEditionView[] {
  return all.filter((v) => v.program.id === programId).sort((a, b) => a.edition.academicYear - b.edition.academicYear
    || (a.edition.intakeTerm === "spring" ? 0 : 1) - (b.edition.intakeTerm === "spring" ? 0 : 1));
}

export interface Facets { fields: string[]; cities: string[]; languages: string[]; universities: { id: string; name: string }[] }

export function buildFacets(views: ProgramEditionView[]): Facets {
  const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();
  const unis = new Map(views.map((v) => [v.university.id, v.university.name]));
  return {
    fields: uniq(views.map((v) => v.program.field)),
    cities: uniq(views.map((v) => v.university.city)),
    languages: uniq(views.map((v) => v.program.language)),
    universities: [...unis].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function applyFilters(views: ProgramEditionView[], q: CatalogQuery, now: Date): ProgramEditionView[] {
  const text = q.q?.toLowerCase();
  const out = views.filter((v) => {
    const { edition: e, program: p, university: u } = v;
    if (text && ![p.name, u.name, p.field, ...p.keywords].some((s) => s.toLowerCase().includes(text))) return false;
    if (q.fields.length && !q.fields.includes(p.field)) return false;
    if (q.city && u.city !== q.city) return false;
    if (q.university && u.id !== q.university) return false;
    if (q.level && p.level !== q.level) return false;
    if (q.language && p.language !== q.language) return false;
    if (q.intake && e.intakeTerm !== q.intake) return false;
    if (q.durationMax && (!p.durationMonths || p.durationMonths > q.durationMax)) return false;
    if (q.tuitionMax) {
      const t = e.tuition.tuitionTotal;
      if (!t || t.amountMinor / 100 > q.tuitionMax) return false;
    }
    if (q.deadlineDays) {
      const d = e.deadlines.application;
      if (!d) return false;
      const ms = new Date(d.at).getTime() - now.getTime();
      if (ms < 0 || ms > q.deadlineDays * 86_400_000) return false;
    }
    // Scholarship filter: SI eligibility until scholarship links are exposed by the catalog module.
    if (q.scholarship && !e.siEligible) return false;
    return true;
  });
  const deadlineOf = (v: ProgramEditionView) => (v.edition.deadlines.application ? new Date(v.edition.deadlines.application.at).getTime() : Infinity);
  const cmp = {
    deadline: (a: ProgramEditionView, b: ProgramEditionView) => deadlineOf(a) - deadlineOf(b),
    name: (a: ProgramEditionView, b: ProgramEditionView) => a.program.name.localeCompare(b.program.name),
    tuition: (a: ProgramEditionView, b: ProgramEditionView) =>
      (a.edition.tuition.tuitionTotal?.amountMinor ?? Infinity) - (b.edition.tuition.tuitionTotal?.amountMinor ?? Infinity),
  }[q.sort];
  return out.sort((a, b) => cmp(a, b) || a.program.name.localeCompare(b.program.name));
}

export function paginate<T>(items: T[], page: number, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages);
  return { items: items.slice((current - 1) * size, current * size), total: items.length, page: current, pages };
}

export function similarPrograms(all: ProgramEditionView[], of: ProgramEditionView, limit = 3): ProgramEditionView[] {
  return pickCurrent(all)
    .filter((v) => v.program.id !== of.program.id)
    .map((v) => ({ v, score: (v.program.field === of.program.field ? 2 : 0) + (v.university.id === of.university.id ? 1 : 0) + (v.program.level === of.program.level ? 0.5 : 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.v.program.name.localeCompare(b.v.program.name))
    .slice(0, limit).map((x) => x.v);
}
