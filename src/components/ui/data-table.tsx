"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Button } from "./button";
import { Checkbox } from "./field";
import { cn } from "./cn";

export type Column<T> = {
  key: string;
  header: string;
  cell?: (row: T) => ReactNode;
  /** Value used for sorting, filtering and CSV. Defaults to row[key]. */
  value?: (row: T) => string | number | boolean | null | undefined;
  sortable?: boolean;
  align?: "left" | "right";
};

type Value = string | number | boolean | null | undefined;

const val = <T,>(c: Column<T>, r: T): Value => (c.value ? c.value(r) : ((r as Record<string, unknown>)[c.key] as Value));

/** RFC 4180 CSV. Cells starting with = + - @ are prefixed to block spreadsheet formula injection. */
export function toCsv<T>(columns: Column<T>[], rows: T[]): string {
  const esc = (v: Value) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map((c) => esc(c.header)).join(","), ...rows.map((r) => columns.map((c) => esc(val(c, r))).join(","))].join("\r\n");
}

export type DataTableProps<T> = {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowId: (row: T) => string;
  pageSize?: number;
  selectable?: boolean;
  selected?: string[];
  onSelectedChange?: (ids: string[]) => void;
  /** Called with the CSV of the filtered+sorted rows; the page decides how to download it. */
  onExportCsv?: (csv: string) => void;
  filterLabel?: string;
  empty?: ReactNode;
};

export function DataTable<T>({ caption, columns, rows, rowId, pageSize = 10, selectable, selected: selectedProp, onSelectedChange, onExportCsv, filterLabel = "Filter rows", empty }: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(0);
  const [inner, setInner] = useState<string[]>([]);
  const selected = selectedProp ?? inner;
  const setSelected = (ids: string[]) => (onSelectedChange ? onSelectedChange(ids) : setInner(ids));

  const view = useMemo(() => {
    const q = query.trim().toLowerCase();
    let r = q ? rows.filter((row) => columns.some((c) => String(val(c, row) ?? "").toLowerCase().includes(q))) : rows;
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col) {
        r = [...r].sort((a, b) => {
          const x = val(col, a), y = val(col, b);
          const cmp = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""), undefined, { numeric: true });
          return sort.dir === "asc" ? cmp : -cmp;
        });
      }
    }
    return r;
  }, [rows, columns, query, sort]);

  const pages = Math.max(1, Math.ceil(view.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const slice = view.slice(cur * pageSize, cur * pageSize + pageSize);
  const sliceIds = slice.map(rowId);
  const allOnPage = sliceIds.length > 0 && sliceIds.every((id) => selected.includes(id));

  const toggleSort = (key: string) => setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full max-w-xs">
          <label htmlFor={`${caption}-filter`} className="sr-only">{filterLabel}</label>
          <input id={`${caption}-filter`} type="search" value={query} onChange={(e) => (setQuery(e.target.value), setPage(0))} placeholder={filterLabel} className="w-full rounded-xl border border-ink/20 bg-white px-3 py-2 text-sm" />
        </div>
        <div className="flex items-center gap-3 text-sm text-muted">
          {selectable && <span aria-live="polite">{selected.length} selected</span>}
          {onExportCsv && <Button size="sm" variant="outline" onClick={() => onExportCsv(toCsv(columns, view))}><Download size={14} aria-hidden /> Export CSV</Button>}
        </div>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-ink/10 bg-white">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-ink/[.04] text-xs uppercase tracking-wide text-muted">
            <tr>
              {selectable && (
                <th scope="col" className="w-10 px-3 py-2">
                  <Checkbox label={<span className="sr-only">Select all rows on this page</span>} checked={allOnPage} onChange={(e) => setSelected(e.target.checked ? Array.from(new Set([...selected, ...sliceIds])) : selected.filter((id) => !sliceIds.includes(id)))} />
                </th>
              )}
              {columns.map((c) => {
                const dir = sort?.key === c.key ? sort.dir : null;
                return (
                  <th key={c.key} scope="col" aria-sort={dir ? (dir === "asc" ? "ascending" : "descending") : c.sortable ? "none" : undefined} className={cn("px-3 py-2 font-semibold", c.align === "right" && "text-right")}>
                    {c.sortable ? (
                      <button type="button" onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-ink">
                        {c.header}
                        {dir === "asc" ? <ArrowUp size={12} aria-hidden /> : dir === "desc" ? <ArrowDown size={12} aria-hidden /> : null}
                      </button>
                    ) : c.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/10">
            {slice.map((row) => {
              const id = rowId(row);
              const on = selected.includes(id);
              return (
                <tr key={id} aria-selected={selectable ? on : undefined} className={cn(on && "bg-brand/20")}>
                  {selectable && (
                    <td className="px-3 py-2">
                      <Checkbox label={<span className="sr-only">Select row {id}</span>} checked={on} onChange={(e) => setSelected(e.target.checked ? [...selected, id] : selected.filter((x) => x !== id))} />
                    </td>
                  )}
                  {columns.map((c) => (
                    <td key={c.key} className={cn("px-3 py-2", c.align === "right" && "text-right")}>{c.cell ? c.cell(row) : String(val(c, row) ?? "")}</td>
                  ))}
                </tr>
              );
            })}
            {slice.length === 0 && (
              <tr><td colSpan={columns.length + (selectable ? 1 : 0)} className="px-3 py-8 text-center text-muted">{empty ?? "No rows match."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <nav aria-label="Pagination" className="flex items-center justify-between text-sm text-muted">
        <span aria-live="polite">{view.length} row{view.length === 1 ? "" : "s"} · page {cur + 1} of {pages}</span>
        <span className="flex gap-1">
          <Button size="sm" variant="outline" aria-label="Previous page" disabled={cur === 0} onClick={() => setPage(cur - 1)}><ChevronLeft size={14} aria-hidden /></Button>
          <Button size="sm" variant="outline" aria-label="Next page" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}><ChevronRight size={14} aria-hidden /></Button>
        </span>
      </nav>
    </div>
  );
}
