import type { StudentProfile } from "@/contracts";
import type { ChatDeps, Conversation, LlmCtx } from "./types";

/** Deterministic memory line from facts, so memory still works with AI off. */
export function factsMemory(p: StudentProfile | null): string {
  if (!p) return "";
  const a = p.academic, d = a.highestDegree;
  const bits = [
    d ? `${d.level}${d.field ? ` in ${d.field}` : ""}${d.country ? ` (${d.country})` : ""}` : null,
    a.grade ? `grade ${a.grade.value} on ${a.grade.scale}` : null,
    a.languageTests[0] ? `${a.languageTests[0].test}${a.languageTests[0].overall ? ` ${a.languageTests[0].overall}` : ""}` : null,
    p.personal.nationality ? `nationality ${p.personal.nationality}` : null,
    p.preferences.targetIntake ? `target intake ${p.preferences.targetIntake}` : null,
    p.preferences.desiredFields.length ? `interested in ${p.preferences.desiredFields.join(", ")}` : null,
  ].filter(Boolean);
  return bits.join("; ");
}

/** Update long-term memory at the end of a turn: facts always, an LLM summary of decisions every few turns. */
export async function updateMemory(deps: ChatDeps, ownerKey: string, conv: Conversation, profile: StudentProfile | null, ctx: LlmCtx, degraded: boolean): Promise<void> {
  let memory = factsMemory(profile);
  const userTurns = conv.messages.filter((m) => m.role === "user").length;
  if (!degraded && userTurns >= 4 && userTurns % 4 === 0) {
    try {
      const recent = conv.messages.slice(-8).map((m) => `${m.role}: ${m.text.slice(0, 300)}`).join("\n");
      const out = await deps.llm.run<{ summary?: string } | string>("chat.light", { instructions: "Summarise in under 60 words the student's decisions, shortlisted programmes and open questions. No personal identifiers beyond facts. Output JSON {\"summary\":string}.", conversation: recent }, ctx);
      const s = typeof out === "string" ? out : out?.summary;
      if (s) memory = `${memory}. ${s.slice(0, 400)}`;
    } catch { /* keep facts-only memory */ }
  }
  if (memory) await deps.store.setMemory(ownerKey, memory.slice(0, 800));
}
