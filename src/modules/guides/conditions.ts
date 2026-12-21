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

/** Unknown facts make comparisons false (never guess). `not` of an unknown is therefore true: use `exists` to guard. */
export function evaluate(c: Condition | undefined, facts: Facts): boolean {
  if (!c) return true;
  switch (c.op) {
    case "all": return c.of.every((x) => evaluate(x, facts));
    case "any": return c.of.some((x) => evaluate(x, facts));
    case "not": return !evaluate(c.of, facts);
    case "exists": { const v = getFact(facts, c.fact); return v !== undefined && v !== null && v !== ""; }
    case "in": return c.values.includes(getFact(facts, c.fact) as never);
    case "includes": { const v = getFact(facts, c.fact); return Array.isArray(v) && v.includes(c.value); }
    default: {
      const v = getFact(facts, c.fact);
      if (v === undefined || v === null) return false;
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
