import { parseNumber } from "../text";
import { RawProgram, type Level } from "../types";

/**
 * Rows from a CSV or JSON paste (university page data, spreadsheets, the collection scripts). One row is one programme:
 * name, university, code?, level?, credits, language, fields, tuition, first instalment, deadline, url, city.
 * Header names are matched loosely ("Programme name", "program_name" and "name" are the same column).
 */

const ALIASES: Record<string, string[]> = {
  name: ["name", "programme", "program", "programmename", "programname", "title", "programmetitle"],
  university: ["university", "universityname", "institution", "school"],
  programCode: ["code", "programcode", "programmecode", "applicationcode", "portalcode"],
  level: ["level", "degree", "degreelevel", "cycle"],
  credits: ["credits", "ects", "hp", "credit"],
  language: ["language", "languageofinstruction", "instructionlanguage"],
  fields: ["fields", "field", "subjects", "subjectareas", "area", "areas"],
  tuitionTotal: ["tuition", "tuitiontotal", "totaltuition", "totaltuitionfee", "fee", "tuitionsek", "tuitiontotalsek"],
  tuitionFirst: ["firsttuition", "firstinstalment", "firstinstallment", "tuitionfirstinstalment", "firsttuitionfee", "firsttuitioninstalmentsek"],
  deadline: ["deadline", "applicationdeadline", "applicationclose", "closes", "applicationcloses"],
  url: ["url", "link", "programmeurl", "programurl", "universityurl", "page", "website"],
  city: ["city", "location"],
  currency: ["currency"],
  period: ["period", "intake", "periodlabel"],
  startDate: ["startdate", "start", "coursestarts"],
};
const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
const FIELD_OF: Record<string, string> = Object.fromEntries(Object.entries(ALIASES).flatMap(([f, as]) => as.map((a) => [a, f])));

/** RFC 4180-ish: quotes, doubled quotes, commas or semicolons or tabs, \r\n. */
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [",", ";", "\t"].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim() !== "")) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

type Loose = Record<string, unknown>;
function toObjects(input: string): Loose[] | { error: string } {
  const t = input.trim();
  if (t.startsWith("[") || t.startsWith("{")) {
    let j: unknown;
    try { j = JSON.parse(t); } catch { return { error: "That is not valid JSON." }; }
    const list = Array.isArray(j) ? j : Array.isArray((j as Loose)?.programmes) ? (j as Loose).programmes : Array.isArray((j as Loose)?.programs) ? (j as Loose).programs : Array.isArray((j as Loose)?.rows) ? (j as Loose).rows : null;
    if (!list) return { error: "Expected a JSON list of programmes (or an object with a `programmes` list)." };
    // one university file with `university` at the top and programmes below, as the collection scripts write them
    const topUni = (j as Loose)?.university;
    const uniName = typeof topUni === "string" ? topUni : typeof (topUni as Loose)?.name === "string" ? String((topUni as Loose).name) : undefined;
    return (list as unknown[]).filter((x): x is Loose => !!x && typeof x === "object").map((o) => (uniName && o.university == null ? { ...o, university: uniName } : o));
  }
  const rows = parseCsv(input);
  if (rows.length < 2) return { error: "A CSV needs a header row and at least one programme." };
  const head = rows[0]!;
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

const str = (v: unknown) => (v == null ? "" : typeof v === "string" ? v.trim() : String(v).trim());
const num = (v: unknown): number | null => { if (typeof v === "number") return Number.isFinite(v) ? v : null; const s = str(v); return s ? parseNumber(s) : null; };
function levelOf(v: string): Level {
  const t = v.toLowerCase();
  if (!t) return "master";
  if (t.includes("master")) return "master";
  if (t.includes("bachelor")) return "bachelor";
  if (t.includes("phd") || t.includes("doctor")) return "phd";
  return "other";
}
function isoDate(v: string): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(v);
  return v && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : undefined;
}

export interface RowParseResult { programs: RawProgram[]; skipped: { index: number; reason: string }[]; total: number; error?: string }

export function parseRows(input: string, defaults: { university?: string } = {}): RowParseResult {
  const objs = toObjects(input);
  if ("error" in objs) return { programs: [], skipped: [], total: 0, error: objs.error };
  const programs: RawProgram[] = [], skipped: { index: number; reason: string }[] = [];
  objs.forEach((o, index) => {
    const v: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(o)) { const f = FIELD_OF[key(k)]; if (f && v[f] === undefined && str(val) !== "") v[f] = val; }
    const name = str(v.name), university = str(v.university) || defaults.university || "";
    if (!name) return void skipped.push({ index, reason: "missing programme name" });
    if (!university) return void skipped.push({ index, reason: "missing university" });
    const credits = num(v.credits);
    const fields = Array.isArray(v.fields) ? v.fields.map(str).filter(Boolean) : str(v.fields) ? str(v.fields).split(/[;,|]/).map((s) => s.trim()).filter(Boolean) : [];
    const deadline = isoDate(str(v.deadline));
    if (str(v.deadline) && !deadline) return void skipped.push({ index, reason: `unreadable deadline "${str(v.deadline).slice(0, 30)}"` });
    const parsed = RawProgram.safeParse({
      programCode: str(v.programCode), name, university, level: levelOf(str(v.level)), levelText: str(v.level), language: str(v.language),
      credits, durationYears: credits ? Math.round((credits / 60) * 10) / 10 : null, city: str(v.city), pace: "", subjectAreas: fields, teachingForm: "",
      periodLabel: str(v.period), startDate: str(v.startDate), applicationWindow: "", firstTuitionSek: num(v.tuitionFirst), totalTuitionSek: num(v.tuitionTotal),
      universityUrl: str(v.url), portalSelectionId: "", applicationDeadline: deadline, fields, currency: str(v.currency) || "SEK",
    });
    if (parsed.success) programs.push(parsed.data);
    else skipped.push({ index, reason: parsed.error.issues[0]?.message ?? "invalid row" });
  });
  return { programs, skipped, total: objs.length };
}
