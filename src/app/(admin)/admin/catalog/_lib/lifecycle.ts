import { AppError, type ProgramEdition } from "@/contracts";

/** Admin review lifecycle. AI and ingestion can only reach `in_review`; `published` needs a human with catalog.publish. */
export const REVIEW_TRANSITIONS: Record<ProgramEdition["reviewStatus"], ProgramEdition["reviewStatus"][]> = {
  draft: ["in_review"],
  in_review: ["draft", "published"],
  published: ["draft", "archived"],
  archived: ["draft"],
};
/** Public lifecycle: expected -> open -> closed -> archived (never backwards by hand except reopening a closed round). */
export const PUBLIC_TRANSITIONS: Record<ProgramEdition["status"], ProgramEdition["status"][]> = {
  expected: ["open", "archived"],
  open: ["closed"],
  closed: ["archived", "open"],
  archived: [],
};

export function assertReviewTransition(from: ProgramEdition["reviewStatus"], to: ProgramEdition["reviewStatus"]) {
  if (!REVIEW_TRANSITIONS[from].includes(to)) throw new AppError("conflict", `Cannot move an edition from ${from} to ${to}.`);
}
export function assertPublicTransition(from: ProgramEdition["status"], to: ProgramEdition["status"]) {
  if (!PUBLIC_TRANSITIONS[from].includes(to)) throw new AppError("conflict", `Cannot move an edition from ${from} to ${to}.`);
}

/**
 * Maker-checker (LEGACY_PARITY M2): the person who submitted an edition cannot approve it, unless they are the owner.
 */
export function assertCheckerIsNotMaker(submittedBy: string | undefined, approver: { userId: string; roles: string[] }) {
  if (submittedBy && submittedBy === approver.userId && !approver.roles.includes("owner")) {
    throw new AppError("forbidden", "A second person must approve this submission.");
  }
}

/** Fields that must be re-verified when an edition is cloned for a new intake. */
export const TIME_SENSITIVE_FIELDS = ["programCode", "deadlines", "tuition", "requirements.languages", "requirements.documents"] as const;
