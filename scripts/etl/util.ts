import { createHash } from "node:crypto";
import type { LegacyRow } from "./types";

export const normaliseName = (s: unknown): string =>
  String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const stable = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(stable);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "bigint") return v.toString();
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, stable(x)]));
  }
  return v;
};

export const checksum = (v: unknown): string => createHash("sha256").update(JSON.stringify(stable(v))).digest("hex");

/** Order-independent digest of a set of source ids. */
export const idsChecksum = (ids: string[]): string => checksum([...ids].sort());

export const str = (row: LegacyRow, key: string): string | null => {
  const v = row[key];
  return v === null || v === undefined || v === "" ? null : String(v);
};

export const toDate = (v: unknown): Date | null => {
  if (v === null || v === undefined || v === "") return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
};
