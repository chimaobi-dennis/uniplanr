import type { CriterionResult } from "./types";

/** Plain-English label for UI/plan builders. Machine consumers should use key/reason/detail. */
export function describeCriterion(c: CriterionResult): string {
  const d = c.detail;
  switch (c.reason) {
    case "ok": case "ok_not_required": return `${c.key}: requirement met`;
    case "ok_exempt": return `Language requirement waived (${d.basis})`;
    case "profile_missing": return `${c.key}: we need more information from you${d.missing ? ` (${d.missing})` : ""}`;
    case "requirement_unknown": return `${c.key}: the programme's requirement could not be confirmed; check the official page`;
    case "below_minimum": return `${c.key}: minimum ${d.required}, you have ${d.actual}`;
    case "level_too_low": return `Requires a ${d.required} degree; yours is ${d.actual}`;
    case "degree_in_progress": return `Degree not yet completed (expected ${d.expectedCompletion})`;
    case "field_not_accepted": return `Your degree field (${d.actual}) is not among the accepted fields`;
    case "nationality_not_eligible": return `Not open to your nationality`;
    case "field_related_only": return `Your degree field is related to the accepted fields; the university decides`;
    case "test_below_minimum": return `Language test below the minimum (${d.required})`;
    case "test_expired": return `Your language test will be too old at the deadline`;
    case "no_test": return `No language test yet (${d.required} needed)`;
    case "test_planned": return `Language test planned for ${d.plannedOn}; result must arrive before the deadline`;
    case "can_obtain_before_deadline": return `Language test still obtainable before the deadline (${d.daysLeft} days left)`;
    case "too_late_to_obtain": return `Too late to obtain the required language test before the deadline`;
    case "conversion_unverified": return `Your test is not listed by the programme; equivalence is unverified`;
    case "scale_mismatch_unverified": return `Grade scales differ; conversion is unverified`;
    case "exemption_unconfirmed": return `Language requirement may be waived for you; check the programme page`;
    case "deadline_passed": return `The application deadline has passed`;
    case "edition_not_open": return `Applications are not open for this round`;
    case "over_budget": return `Annual cost ${d.annualCost} SEK exceeds your budget ${d.budget} SEK`;
    case "missing_documents": return `Documents still to prepare: ${d.missing}`;
  }
}
