import type { Condition } from "./types";

export type Facts = Record<string, unknown>;

export function getFact(facts: Facts, path: string): unknown {
  let cur: unknown = facts;
  for (const part of path.split(".")) {
    if (cur && typeof cur === "object" && part in (cur as object)) cur = (cur as Record<string, unknown>)[part];
    else return undefined;
  }
  return cur;
}

const present = (v: unknown) => v !== undefined && v !== null && v !== "";

/** Unknown facts make comparisons false (never guess). Guard `not` with `exists`. */
export function evaluate(c: Condition | undefined, facts: Facts): boolean {
  if (!c) return true;
  if ("all" in c) return c.all.every((x) => evaluate(x, facts));
  if ("any" in c) return c.any.some((x) => evaluate(x, facts));
  if ("not" in c) return !evaluate(c.not, facts);
  const v = getFact(facts, c.fact);
  switch (c.op) {
    case "exists": return present(v);
    case "missing": return !present(v);
    case "in": return Array.isArray(c.value) && (Array.isArray(v) ? v.some((x) => (c.value as unknown[]).includes(x)) : (c.value as unknown[]).includes(v));
    case "nin": return Array.isArray(c.value) && present(v) && !(c.value as unknown[]).includes(v);
    default: {
      if (!present(v)) return false;
      switch (c.op) {
        case "eq": return v === c.value;
        case "neq": return v !== c.value;
        case "gt": return (v as number) > (c.value as number);
        case "gte": return (v as number) >= (c.value as number);
        case "lt": return (v as number) < (c.value as number);
        case "lte": return (v as number) <= (c.value as number);
      }
    }
  }
  return false;
}
