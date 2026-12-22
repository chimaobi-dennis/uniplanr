import feeStatus from "../../../content/reference/fee-status.json";
import type { Facts } from "./conditions";
import { setFact } from "./guide-util";
import type { GuideStep } from "./guide";

const EXEMPT = new Set<string>(feeStatus.exemptCountries);

/** Profile -> fact bag used by template conditions. Unknown stays unknown (undefined): conditions never guess. */
export function factsFromProfile(p: { personal?: { nationality?: string; timeZone?: string }; academic?: { languageTests?: unknown[] } & Record<string, unknown> } | null | undefined, extra: Facts = {}): Facts {
  const nat = p?.personal?.nationality;
  const tests = p?.academic?.languageTests;
  return {
    ...extra,
    profile: {
      ...(p?.academic ? { academic: p.academic } : {}),
      nationality: nat,
      tuitionCategory: nat ? (EXEMPT.has(nat) ? "eu" : "non_eu") : undefined,
      requiresResidencePermit: nat ? !EXEMPT.has(nat) : undefined,
      languageTest: Array.isArray(tests) && tests.length ? tests[0] : undefined,
      timeZone: p?.personal?.timeZone,
    },
    timeZone: p?.personal?.timeZone,
  };
}

/** Re-apply what the student wrote through forms (profile-targeted fields of completed steps). */
export function overlayAnswers(facts: Facts, steps: GuideStep[]): Facts {
  for (const s of steps) {
    if (s.status !== "done") continue;
    for (const b of s.template.blocks) {
      if (b.type !== "form") continue;
      for (const f of b.fields) if (f.writesTo?.kind === "profile" && s.answers[f.key] !== undefined) setFact(facts, f.writesTo.path, s.answers[f.key]);
    }
  }
  return facts;
}
