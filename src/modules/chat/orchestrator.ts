import { AppError, type Actor, type ChatToolName, type ChatToolResult, type StudentProfile } from "@/contracts";
import type { ChatEvent } from "./api";
import { AI_NOT_CONFIGURED } from "./ai";
import { extractProfile, hasContent, looksLikeProfileInfo } from "./extract";
import { updateMemory } from "./memory";
import { profileMissing, freeEntitlements } from "./profile-helpers";
import { buildSystemPrompt } from "./prompt";
import {
  MODERATION_REPLY, detectFrustration, moderate, sanitizeInput, scopeRefusal, supportHandoffMessage, wrapUntrusted,
} from "./safety";
import { ToolCallFilter } from "./toolcall";
import { entitlementsFor, executeTool, toolNames } from "./tools";
import type { ChatDeps, Conversation, LlmCtx, StoredMessage, ToolContext } from "./types";

/** Tools that stay available when the AI budget is exhausted (no model-heavy work, plan stays usable). */
const DEGRADED_TOOLS: ChatToolName[] = ["getProfile", "updateProfile", "getGuide", "getDeadlines", "completeStep", "explainStep", "searchKnowledge", "getProgram"];

const ownerKeyOf = (a: Actor) => a.userId ?? a.anonymousId;
const summarise = (p: StudentProfile | null) => (p ? JSON.stringify({ personal: p.personal, academic: p.academic, preferences: p.preferences }) : "{}");

function stripUpgrade(r: ChatToolResult): ChatToolResult { const { upgrade: _u, ...rest } = r; void _u; return rest as ChatToolResult; }

export async function* handleTurn(deps: ChatDeps, actor: Actor, input: { conversationId?: string; text: string }): AsyncGenerator<ChatEvent> {
  const cfg = deps.config;
  const owner = ownerKeyOf(actor);
  if (!owner) throw new AppError("unauthenticated", "Start a session first");

  // ── conversation (ownership derived from the session, never from the id alone)
  let conv: Conversation | null = input.conversationId ? await deps.store.get(input.conversationId) : null;
  if (input.conversationId && (!conv || conv.ownerKey !== owner)) throw new AppError("not_found", "Conversation not found");
  conv ??= await deps.store.create(owner, deps.now().toISOString(), actor.userId ? "user" : "guest");
  yield { type: "conversation", conversationId: conv.id };

  const at = () => deps.now().toISOString();
  const addMessage = (m: Omit<StoredMessage, "id" | "at">) => { conv!.messages.push({ id: deps.newId(), at: at(), ...m }); conv!.updatedAt = at(); };
  const finish = async function* (reply: string, kind?: Extract<ChatEvent, { type: "notice" }>["kind"]): AsyncGenerator<ChatEvent> {
    if (kind) yield { type: "notice", kind, message: reply }; else yield { type: "text", delta: reply };
    addMessage({ role: "assistant", text: reply });
    await deps.store.save(conv!);
    yield { type: "done", conversationId: conv!.id };
  };

  // ── input: cap, sanitise, scope, moderation, frustration
  const { text } = sanitizeInput(input.text, cfg.inputMaxChars);
  if (!text) { yield { type: "error", code: "validation_failed", retryable: false, message: "Please type a message." }; yield { type: "done", conversationId: conv.id }; return; }
  addMessage({ role: "user", text });
  if (conv.title === "New chat") conv.title = text.slice(0, 60);

  const scope = scopeRefusal(text);
  if (scope) { yield* finish(scope, "refusal"); return; }

  const llmCtxBase = { userId: actor.userId, conversationId: conv.id };
  const ents0 = await entitlementsFor(actor, deps, (id) => freeEntitlements(id, deps.now()));
  const llmCtx: LlmCtx = { ...llmCtxBase, plan: ents0.plan };

  const mod = await moderate(text, (t) => deps.llm.run<{ abusive: boolean }>("classify", { instructions: 'Return JSON {"abusive":boolean}: true for harassment, hate, threats or sexual abuse directed at the assistant or others. Study questions are never abusive.', text: t }, llmCtx));
  if (!mod.allowed) { deps.logger.warn("moderation.blocked", { conversationId: conv.id }); yield* finish(MODERATION_REPLY, "refusal"); return; }

  if (detectFrustration(text)) {
    conv.humanHandoff = true;
    yield* finish(supportHandoffMessage(cfg.support, deps.now()), "handoff");
    return;
  }

  // ── entitlements and budget (the model never decides access)
  const ents = ents0;
  const budget = await deps.billing.checkBudget(ents.userId, cfg.turnEstimateMicroUsd).catch(() => ({ allowed: true, degrade: false, upgradeOffer: null }));
  const degraded = !budget.allowed || budget.degrade || ents.aiBudget.exhausted;
  if (degraded) {
    deps.logger.info("budget.degraded", { conversationId: conv.id, plan: ents.plan });
    if (!conv.upgradeOffered && budget.upgradeOffer) { conv.upgradeOffered = true; yield { type: "notice", kind: "upgrade", message: budget.upgradeOffer.message }; }
  }

  let profileCache: StudentProfile | null | undefined;
  const profile = async () => (profileCache === undefined ? (profileCache = await deps.accounts.getProfile(actor)) : profileCache);
  const tctx: ToolContext = { actor, entitlements: ents, conversationId: conv.id, deps, profile };

  // ── profile extraction with confirm-before-save
  if (!degraded) {
    const pendingBefore = conv.pending;
    const yes = /^(yes|yep|yeah|correct|right|that'?s right|confirm(ed)?|ok(ay)?|sure)\b/i.test(text);
    if (pendingBefore.length && yes) {
      for (const p of pendingBefore) await deps.accounts.updateProfile(actor, p.patch);
      conv.pending = []; profileCache = undefined;
    } else if (looksLikeProfileInfo(text)) {
      const ex = await extractProfile(deps, llmCtx, text, summarise(await profile()));
      if (hasContent(ex.certain)) { profileCache = await deps.accounts.updateProfile(actor, ex.certain); }
      conv.pending = ex.uncertain.filter((u) => hasContent(u.patch));
    } else if (pendingBefore.length) conv.pending = [];
  }

  const p0 = await profile();
  const mem = actor.userId || actor.anonymousId ? await deps.store.getMemory(owner) : undefined;
  const allowedTools = degraded ? DEGRADED_TOOLS : toolNames;
  const system = buildSystemPrompt({
    profile: p0, missing: profileMissing(p0).missing, pending: conv.pending.map((x) => x.label), memory: mem,
    studentTurns: conv.messages.filter((m) => m.role === "user").length, degraded, upgradeOffered: conv.upgradeOffered, entitlements: { plan: ents.plan },
  }, cfg, allowedTools);

  // 10-turn window (configurable): the last N exchanges plus the new message
  const history = conv.messages.slice(0, -1).filter((m) => m.text).slice(-cfg.historyTurns * 2);
  const msgs: { role: "user" | "assistant"; content: string }[] = [...history.map((m) => ({ role: m.role, content: m.text })), { role: "user", content: text }];

  // ── tool loop
  let finalText = "";
  const cards: { tool: ChatToolName; result: ChatToolResult }[] = [];
  let failed: { code: string; retryable: boolean } | null = null;
  for (let step = 0; step <= cfg.maxToolSteps; step++) {
    const last = step === cfg.maxToolSteps;
    const filter = new ToolCallFilter();
    const sys = last ? `${system}\n\nAnswer now in plain text. Do not call any more tools.` : system;
    let stepVisible = "";
    let gotText = false, err: { code: string; retryable: boolean } | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      err = null;
      for await (const ev of deps.llm.stream(degraded ? "chat.light" : "chat.main", { system: sys, messages: msgs }, llmCtx)) {
        if (ev.type === "text") { const out = filter.push(ev.delta); if (out) { gotText = true; stepVisible += out; yield { type: "text", delta: out }; } }
        else if (ev.type === "error") { err = { code: ev.code, retryable: ev.retryable }; break; }
      }
      if (!err || gotText || !err.retryable) break; // retry once, only if nothing reached the student yet
      deps.logger.warn("llm.retry", { conversationId: conv.id, code: err.code });
    }
    if (err) { failed = err; break; }
    const fin = filter.finish();
    if (fin.visible) { stepVisible += fin.visible; yield { type: "text", delta: fin.visible }; }
    finalText += stepVisible;
    if (!fin.call || last) { if (fin.malformed && !stepVisible) failed = { code: "malformed_tool_call", retryable: true }; break; }

    // execute one tool call
    const { name, result } = await executeTool(fin.call.name, fin.call.input, tctx);
    deps.logger.info("tool.call", { conversationId: conv.id, tool: name ?? "unknown", step });
    let shown = result;
    if (result.upgrade) { if (conv.upgradeOffered) shown = stripUpgrade(result); else conv.upgradeOffered = true; }
    if (name) { cards.push({ tool: name, result: shown }); yield { type: "tool_result", tool: name, result: shown }; }
    if (name === "updateProfile" || name === "createGuide") profileCache = undefined;
    if (name === "updateProfile" && result.ok) conv.pending = [];
    const payload = JSON.stringify({ tool: fin.call.name, ...shown }).slice(0, cfg.toolResultMaxChars);
    msgs.push({ role: "assistant", content: `${fin.text}\n<tool_call>${JSON.stringify(fin.call)}</tool_call>`.trim() });
    msgs.push({ role: "user", content: `<tool_result>\n${wrapUntrusted(`tool:${fin.call.name}`, payload)}\n</tool_result>\nContinue. Do not repeat the raw data; speak to the student.` });
    if (stepVisible) finalText += "\n\n";
  }

  if (failed) {
    // Never cut mid-answer silently: keep what was said, offer a retry; degrade to knowledge-base text when budget/AI is off.
    const notConfigured = AI_NOT_CONFIGURED.has(failed.code);
    if (notConfigured) yield { type: "notice", kind: "degraded", message: "Uniplanr's AI assistant is not set up on this server yet, so I can only share what is in our guides. You can still browse programmes and your plan." };
    if (failed.code === "BUDGET_EXCEEDED" || failed.code === "AI_DISABLED" || notConfigured) {
      const hits = await deps.knowledge.searchKnowledge(text, { limit: 2 }).catch(() => []);
      const body = hits.length
        ? `I can't do a full answer right now, but here is what our guides say:\n${hits.map((h) => `• ${h.title}: ${h.snippet}${h.stale ? " (please verify on the official page)" : ""} Source: ${h.sourceUrl}`).join("\n")}`
        : "I can't do a full answer right now. Your plan and deadlines are all still available, and the official pages are the best place to double-check details.";
      finalText += body;
      yield { type: "text", delta: body };
      if (!notConfigured && !conv.upgradeOffered && ents.plan !== "premium") { conv.upgradeOffered = true; yield { type: "notice", kind: "upgrade", message: budget.upgradeOffer?.message ?? "Upgrade for a larger AI budget." }; }
    } else {
      yield { type: "error", code: failed.code, retryable: failed.retryable, message: "Something interrupted that answer. Please try again; your message is saved." };
    }
  }

  if (finalText.trim() || cards.length) addMessage({ role: "assistant", text: finalText.trim(), tools: cards.length ? cards : undefined });
  await deps.store.save(conv);
  await updateMemory(deps, owner, conv, await profile(), llmCtx, degraded).catch(() => {});
  yield { type: "done", conversationId: conv.id };
}
