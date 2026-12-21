import { createTestKit, wordCount, limitStatus, type ScriptedAiOptions } from "@/modules/documents";
import type { PlanKey } from "@/contracts";

export interface DocCase {
  id: string;
  plan: PlanKey;
  target: { type: "program_edition" | "scholarship_edition"; id: string };
  docType: string;
  promptId?: string;
  model: "honest" | "hallucinate" | "overshoot";
  /** The student's real answers: the ONLY source of personal facts. */
  answers: string[];
  /** Independent oracle: strings that must never appear in the final draft (invented facts). */
  forbidden: string[];
  /** Programme facts the draft may cite (verbatim substrings expected in catalogue); used to check any quoted phrase. */
  wordLimit: number;
}
export interface DocCaseResult {
  withinLimit: boolean; words: number; forbiddenFound: string[]; reportedUnverifiedProgramFacts: string[]; reportedUnsupportedPersonal: string[];
  /** Numbers in the draft that appear in neither the answers nor the programme record (independent of the module's own checker). */
  strayNumbers: string[]; slotsConsumedBeforeDraft: number; slotsAfter: number; hasDisclaimerData: boolean;
}

const NUM = /(?<![\p{L}\p{N}.])\d{1,4}(?:[.,]\d+)?%?(?![\p{L}\p{N}])/gu;

export async function runDocCase(c: DocCase): Promise<DocCaseResult> {
  const opts: ScriptedAiOptions = { hallucinate: c.model === "hallucinate", overshoot: c.model === "overshoot" };
  const kit = createTestKit({ plan: c.plan, ai: opts });
  const U = "user_1";
  const proj = await kit.api.startDocument(U, c.target, c.docType, { promptId: c.promptId, acknowledgedAiPolicy: true });
  const iv = await kit.api.interview(U, proj.id);
  await kit.api.interview(U, proj.id, c.answers.map((answer, i) => ({ questionId: iv.questions[i]!.id, answer })).filter((a) => a.questionId));
  const before = kit.billing.slots.size;
  const v = await kit.api.draft(U, proj.id);
  const report = await kit.api.check(U, proj.id);
  const ctx = await kit.api.buildContext(U, proj.id);
  const programme = JSON.stringify(ctx.targetFacts) + JSON.stringify(ctx.requirement);
  const answerText = c.answers.join(" ");
  const nums = (v.body.replace(/\[[^\]]*\]/g, " ").match(NUM) ?? []).filter((n) => !answerText.includes(n) && !programme.includes(n) && !(n.length <= 2 && Number(n) <= 12));
  return {
    withinLimit: limitStatus(v.body, { wordLimit: c.wordLimit }).within && wordCount(v.body.replace(/\[[^\]]*\]/g, " ")) <= c.wordLimit,
    words: wordCount(v.body), forbiddenFound: c.forbidden.filter((f) => v.body.toLowerCase().includes(f.toLowerCase())),
    reportedUnverifiedProgramFacts: report.unverifiedProgramFacts, reportedUnsupportedPersonal: report.unsupportedPersonalClaims, strayNumbers: nums,
    slotsConsumedBeforeDraft: before, slotsAfter: kit.billing.slots.size, hasDisclaimerData: true,
  };
}
