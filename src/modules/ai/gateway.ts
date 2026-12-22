import { z } from "zod";
import type { ChatMessage, GenerateRequest, ProviderAdapter, AdapterResolver } from "./adapters/types";
import { CircuitBreaker } from "./breaker";
import {
  classifyError, GatewayError, INFRA_CLASSES, RETRY_SAME_MODEL, type ErrorClass, ProviderError,
} from "./errors";
import { noopLogger, redact, type GatewayLogger } from "./privacy";
import type { AiRegistryRepository } from "./registry/repository";
import { getTask, listTasks, missingCapabilities, type TaskSpec } from "./tasks";
import type {
  ModelChain, ModelRecord, Plan, ProviderRecord, RouteVersion, RunContext, RunResult, RunUsage, UsageRecord,
} from "./types";

/** Owned by each module: how its task builds a prompt and validates I/O. Prompts live with the caller, never here. */
export interface TaskHandler<I = unknown, O = unknown> {
  promptVersion: string;
  inputSchema?: z.ZodType<I>;
  /** Required for json tasks. */
  outputSchema?: z.ZodType<O>;
  build(input: I): { system?: string; messages: ChatMessage[] };
  /** Optional golden-set scorer (0..1). Default: expected is a deep subset of the output. */
  score?(output: O, expected: unknown): number;
}

export interface RunOptions {
  /** Admin test runs only: bypass the route and use exactly this model (drafts allowed). */
  forceModelId?: string;
}

/** Port to billing (WS-L). The gateway checks before a call and records after it. */
export interface BudgetPort {
  checkBudget(req: { userId: string | null; plan: Plan; taskKey: string; estimatedCostMicroUsd: number }): Promise<{ allowed: boolean; reason?: string }>;
  recordUsage(u: UsageRecord): Promise<void>;
}

export interface GatewayDeps {
  repo: AiRegistryRepository;
  resolveAdapter: AdapterResolver;
  budget?: BudgetPort;
  logger?: GatewayLogger;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  defaultTimeoutMs?: number;
  /** Delay before the single same-model retry. */
  backoffMs?: number;
  breaker?: { failureThreshold?: number; cooldownMs?: number; onOpen?: (modelId: string, info: { failures: number; cooldownMs: number }) => void };
}

export type StreamEvent =
  | { type: "text"; delta: string }
  | { type: "done"; usage: RunUsage; model: RunResult<string>["model"]; promptVersion: string; fallbackUsed: boolean }
  | { type: "error"; code: "STREAM_INTERRUPTED" | "ALL_MODELS_FAILED" | "BUDGET_EXCEEDED" | "AI_DISABLED" | "NO_AVAILABLE_MODEL"; retryable: boolean; message: string };

interface Candidate { model: ModelRecord; provider: ProviderRecord; adapter: ProviderAdapter }
interface Plan_ { task: TaskSpec; handler: TaskHandler; route: RouteVersion; candidates: Candidate[]; maxOutputTokens: number; temperature?: number; timeoutMs: number; system?: string; messages: ChatMessage[] }

const approxTokens = (s: string) => Math.ceil(s.length / 4);
export const costMicroUsd = (inTok: number, outTok: number, m: Pick<ModelRecord, "priceInPerMTokMicroUsd" | "priceOutPerMTokMicroUsd">) =>
  Math.round((inTok * m.priceInPerMTokMicroUsd + outTok * m.priceOutPerMTokMicroUsd) / 1_000_000);

function extractJson(text: string): unknown {
  const t = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(t);
  const body = fenced ? fenced[1]!.trim() : t;
  try { return JSON.parse(body); } catch {
    const a = body.indexOf("{"), b = body.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(body.slice(a, b + 1));
    throw new Error("no JSON object found");
  }
}

function bucket(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 100;
}

export function createGateway(deps: GatewayDeps) {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = deps.random ?? Math.random;
  const log = deps.logger ?? noopLogger;
  const defaultTimeoutMs = deps.defaultTimeoutMs ?? 20_000;
  const backoffMs = deps.backoffMs ?? 200;
  const breaker = new CircuitBreaker({
    failureThreshold: deps.breaker?.failureThreshold ?? 3,
    cooldownMs: deps.breaker?.cooldownMs ?? 30_000,
    now,
    onOpen: (id, info) => { log.warn("ai.breaker.open", { modelId: id, ...info }); deps.breaker?.onOpen?.(id, info); },
  });
  const handlers = new Map<string, TaskHandler>();

  function registerHandler<I, O>(taskKey: string, h: TaskHandler<I, O>) {
    const task = getTask(taskKey);
    if (!task) throw new GatewayError("UNKNOWN_TASK", `unknown task ${taskKey}`);
    if (task.output === "json" && !h.outputSchema) throw new GatewayError("NO_HANDLER", `${taskKey} is a json task: outputSchema required`);
    handlers.set(taskKey, h as TaskHandler);
  }

  // ───────── planning: settings, route, chain, budget ─────────
  async function plan(taskKey: string, input: unknown, ctx: RunContext, forStream: boolean, opts: RunOptions = {}): Promise<Plan_> {
    const task = getTask(taskKey);
    if (!task) throw new GatewayError("UNKNOWN_TASK", `unknown task ${taskKey}`);
    const settings = await deps.repo.getSettings();
    if (settings.globalKillSwitch) throw new GatewayError("AI_DISABLED", "AI is switched off (templates only)");
    const handler = handlers.get(taskKey);
    if (!handler) throw new GatewayError("NO_HANDLER", `no handler registered for ${taskKey}`);
    if (forStream && task.output === "json") throw new GatewayError("INVALID_INPUT", `${taskKey} is a json task; use run()`);
    let parsed = input;
    if (handler.inputSchema) {
      const r = handler.inputSchema.safeParse(input);
      if (!r.success) throw new GatewayError("INVALID_INPUT", `invalid input for ${taskKey}`, r.error.issues);
      parsed = r.data;
    }
    let route = await deps.repo.getActiveRoute(taskKey);
    if (!route && !opts.forceModelId) throw new GatewayError("NO_ROUTE", `no active route for ${taskKey}`);
    route ??= { taskKey, version: 0, status: "draft", createdAt: "", createdBy: "", note: "", config: { primary: opts.forceModelId!, fallbacks: [], params: {}, planOverrides: {} } };

    const base: ModelChain = (ctx.plan && route.config.planOverrides[ctx.plan]) || route.config;
    let ids = opts.forceModelId ? [opts.forceModelId] : [base.primary, ...base.fallbacks];
    const canary = route.config.canary;
    if (!opts.forceModelId && canary && canary.percent > 0 && !(ctx.plan && route.config.planOverrides[ctx.plan])) {
      const seed = ctx.requestId ?? ctx.userId ?? String(random());
      if (bucket(seed) < canary.percent) ids = [canary.modelId, ...ids];
    }
    ids = [...new Set(ids)];

    const candidates: Candidate[] = [];
    for (const id of ids) {
      const model = await deps.repo.getModel(id);
      const okStatus = opts.forceModelId ? model?.status !== "disabled" : model?.status === "active" || model?.status === "deprecated";
      if (!model || !okStatus) continue;
      if (missingCapabilities(task, model.capabilities).length) continue;
      const provider = await deps.repo.getProvider(model.providerId);
      if (!provider || provider.status !== "active") continue;
      if (provider.kind === "openrouter") {
        const vendor = model.providerModelId.split("/")[0] ?? "";
        if (!provider.vendorAllowList.includes(vendor)) continue; // owner-approved vendors only
      }
      const adapter = await deps.resolveAdapter(provider);
      if (!adapter) continue;
      candidates.push({ model, provider, adapter });
    }
    if (!candidates.length) throw new GatewayError("NO_AVAILABLE_MODEL", `no usable model for ${taskKey}`);

    const built = handler.build(parsed);
    let system = built.system;
    if (task.output === "json" && handler.outputSchema) {
      const schema = JSON.stringify(z.toJSONSchema(handler.outputSchema));
      system = `${system ?? ""}\n\nRespond with ONLY a JSON value matching this JSON Schema, no prose, no code fences:\n${schema}`.trim();
    }
    const maxOutputTokens = Math.min(route.config.params.maxOutputTokens ?? task.defaultMaxOutput, task.maxOutputCeiling);
    const p: Plan_ = {
      task, handler, route, candidates, maxOutputTokens, temperature: route.config.params.temperature,
      timeoutMs: route.config.params.timeoutMs ?? defaultTimeoutMs, system, messages: built.messages,
    };
    await checkBudgets(p, ctx, settings.dailyCostCeilingMicroUsd);
    return p;
  }

  async function checkBudgets(p: Plan_, ctx: RunContext, dailyCeiling: number | null) {
    const inEst = approxTokens((p.system ?? "") + p.messages.map((x) => x.content).join(""));
    // Estimate against the most expensive candidate so a fallback cannot blow the cap.
    const est = Math.max(...p.candidates.map((c) => costMicroUsd(inEst, p.maxOutputTokens, c.model)));
    if (ctx.runBudget && ctx.runBudget.spentMicroUsd + est > ctx.runBudget.capMicroUsd)
      throw new GatewayError("BUDGET_EXCEEDED", "per-run AI budget would be exceeded", { scope: "run" });
    if (dailyCeiling !== null) {
      const d = new Date(now()); d.setUTCHours(0, 0, 0, 0);
      const spent = (await deps.repo.queryUsage({ since: d.toISOString() })).reduce((a, u) => a + u.costMicroUsd, 0);
      if (spent + est > dailyCeiling) throw new GatewayError("BUDGET_EXCEEDED", "global daily AI ceiling reached", { scope: "global" });
    }
    if (deps.budget) {
      const r = await deps.budget.checkBudget({ userId: ctx.userId ?? null, plan: ctx.plan ?? "free", taskKey: p.task.key, estimatedCostMicroUsd: est });
      if (!r.allowed) throw new GatewayError("BUDGET_EXCEEDED", r.reason ?? "budget exceeded", { scope: "user" });
    }
  }

  // ───────── one provider call with timeout ─────────
  function genReq(p: Plan_, c: Candidate, messages: ChatMessage[], signal: AbortSignal): GenerateRequest {
    return {
      providerModelId: c.model.providerModelId, system: p.system, messages, maxOutputTokens: p.maxOutputTokens,
      temperature: p.temperature, timeoutMs: p.timeoutMs, signal, retention: c.provider.retention,
    };
  }

  async function withTimeout<T>(p: Plan_, ctx: RunContext, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const ac = new AbortController();
    const onCtxAbort = () => ac.abort();
    ctx.signal?.addEventListener("abort", onCtxAbort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, rej) => {
      timer = setTimeout(() => { ac.abort(); rej(new ProviderError("timeout", `timed out after ${p.timeoutMs}ms`)); }, p.timeoutMs);
    });
    try { return await Promise.race([fn(ac.signal), timeout]); }
    finally { clearTimeout(timer); ctx.signal?.removeEventListener("abort", onCtxAbort); }
  }

  async function finish(p: Plan_, ctx: RunContext, r: {
    c: Candidate | null; usage: RunUsage; startedAt: number; success: boolean; fallbackUsed: boolean; attempts: number; errorClass: ErrorClass | "content" | null;
  }) {
    const rec: UsageRecord = {
      id: crypto.randomUUID(), at: new Date(now()).toISOString(), taskKey: p.task.key,
      modelId: r.c?.model.id ?? null, providerId: r.c?.provider.id ?? null,
      userId: ctx.userId ?? null, plan: ctx.plan ?? null,
      inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, costMicroUsd: r.usage.costMicroUsd,
      latencyMs: now() - r.startedAt, success: r.success, fallbackUsed: r.fallbackUsed, attempts: r.attempts,
      errorClass: r.errorClass, routeVersion: p.route.version, promptVersion: p.handler.promptVersion,
    };
    if (ctx.runBudget) ctx.runBudget.spentMicroUsd += r.usage.costMicroUsd;
    await deps.repo.appendUsage(rec);
    if (deps.budget) await deps.budget.recordUsage(rec);
    log.info("ai.call", {
      task: rec.taskKey, model: rec.modelId, ok: rec.success, ms: rec.latencyMs, tokIn: rec.inputTokens,
      tokOut: rec.outputTokens, costMicroUsd: rec.costMicroUsd, fallback: rec.fallbackUsed, err: rec.errorClass,
    });
  }

  async function maybeSample(p: Plan_, c: Candidate, req: string, res: string) {
    const s = (await deps.repo.getSettings()).debugSample;
    if (!s.enabled || !s.expiresAt || Date.parse(s.expiresAt) < now() || random() * 100 >= s.percent) return;
    await deps.repo.appendDebugSample({ at: new Date(now()).toISOString(), taskKey: p.task.key, modelId: c.model.id, request: redact(req), response: redact(res) });
  }

  // ───────── run ─────────
  async function run<O = unknown>(taskKey: string, input: unknown, ctx: RunContext = {}, opts: RunOptions = {}): Promise<RunResult<O>> {
    const p = await plan(taskKey, input, ctx, false, opts);
    const startedAt = now();
    const total: RunUsage = { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };
    let attempts = 0;
    let lastClass: ErrorClass | null = null;
    let tried = 0;

    for (const c of p.candidates) {
      if (!breaker.tryAcquire(c.model.id)) continue;
      tried++;
      let sameModelRetries = 0;
      let messages = p.messages;
      let repaired = false;
      for (;;) {
        attempts++;
        try {
          const res = await withTimeout(p, ctx, (signal) => c.adapter.generate(genReq(p, c, messages, signal)));
          const cost = costMicroUsd(res.inputTokens, res.outputTokens, c.model);
          total.inputTokens += res.inputTokens; total.outputTokens += res.outputTokens; total.costMicroUsd += cost;
          let output: unknown = res.text;
          if (p.task.output === "json") {
            const schema = p.handler.outputSchema!;
            let problem: string | null = null;
            try {
              const v = schema.safeParse(extractJson(res.text));
              if (v.success) output = v.data; else problem = v.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
            } catch (e) { problem = (e as Error).message; }
            if (problem !== null) {
              if (!repaired) {
                repaired = true;
                messages = [...p.messages, { role: "assistant", content: res.text }, { role: "user", content: `Your previous answer was not valid: ${problem}. Reply again with ONLY the corrected JSON.` }];
                continue; // one repair retry on the same model
              }
              lastClass = "content";
              break; // next model
            }
          }
          breaker.success(c.model.id);
          const usage = { ...total };
          await finish(p, ctx, { c, usage, startedAt, success: true, fallbackUsed: c !== p.candidates[0] || tried > 1, attempts, errorClass: lastClass });
          await maybeSample(p, c, p.messages.map((m) => m.content).join("\n"), res.text);
          return {
            output: output as O, usage,
            model: { id: c.model.id, providerModelId: c.model.providerModelId, providerId: c.provider.id },
            promptVersion: p.handler.promptVersion, fallbackUsed: c !== p.candidates[0] || tried > 1,
          };
        } catch (err) {
          const cls = classifyError(err);
          lastClass = cls;
          if (INFRA_CLASSES.has(cls)) breaker.failure(c.model.id);
          if (RETRY_SAME_MODEL.has(cls) && sameModelRetries < 1 && !breaker.isOpen(c.model.id) && !ctx.signal?.aborted) {
            sameModelRetries++;
            await sleep(err instanceof ProviderError && err.retryAfterMs ? Math.min(err.retryAfterMs, 2000) : backoffMs);
            continue;
          }
          break; // next model
        }
      }
    }
    await finish(p, ctx, { c: null, usage: total, startedAt, success: false, fallbackUsed: tried > 1, attempts, errorClass: lastClass });
    if (!tried) throw new GatewayError("NO_AVAILABLE_MODEL", `all models for ${taskKey} are cooling down`);
    throw new GatewayError("ALL_MODELS_FAILED", `every model failed for ${taskKey}`, { lastClass });
  }

  // ───────── stream (falls back only before the first token) ─────────
  async function* stream(taskKey: string, input: unknown, ctx: RunContext = {}): AsyncGenerator<StreamEvent> {
    let p: Plan_;
    try { p = await plan(taskKey, input, ctx, true); } catch (e) {
      if (e instanceof GatewayError && (e.code === "BUDGET_EXCEEDED" || e.code === "AI_DISABLED" || e.code === "NO_AVAILABLE_MODEL")) {
        yield { type: "error", code: e.code, retryable: e.code === "NO_AVAILABLE_MODEL", message: e.message };
        return;
      }
      throw e;
    }
    const startedAt = now();
    let attempts = 0, tried = 0;
    let lastClass: ErrorClass | null = null;

    for (const c of p.candidates) {
      if (!breaker.tryAcquire(c.model.id)) continue;
      tried++;
      let sameModelRetries = 0;
      for (;;) {
        attempts++;
        const ac = new AbortController();
        ctx.signal?.addEventListener("abort", () => ac.abort(), { once: true });
        const it = c.adapter.stream(genReq(p, c, p.messages, ac.signal))[Symbol.asyncIterator]();
        let first: IteratorResult<import("./adapters/types").StreamPart>;
        try {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const to = new Promise<never>((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(new ProviderError("timeout", "no first token")); }, p.timeoutMs); });
          try { first = await Promise.race([it.next(), to]); } finally { clearTimeout(timer); }
        } catch (err) {
          const cls = classifyError(err);
          lastClass = cls;
          void it.return?.();
          if (INFRA_CLASSES.has(cls)) breaker.failure(c.model.id);
          if (RETRY_SAME_MODEL.has(cls) && sameModelRetries < 1 && !breaker.isOpen(c.model.id)) { sameModelRetries++; await sleep(backoffMs); continue; }
          break; // fall back: nothing was emitted yet
        }

        // First token (or an immediately empty stream) received: committed to this model.
        let inTok = 0, outTok = 0, outChars = 0, sawUsage = false;
        const handle = (part: import("./adapters/types").StreamPart): StreamEvent | null => {
          if (part.type === "usage") { inTok = part.inputTokens; outTok = part.outputTokens; sawUsage = true; return null; }
          outChars += part.delta.length;
          return { type: "text", delta: part.delta };
        };
        try {
          let cur = first;
          while (!cur.done) {
            const ev = handle(cur.value);
            if (ev) yield ev;
            cur = await it.next();
          }
        } catch (err) {
          const cls = classifyError(err);
          if (INFRA_CLASSES.has(cls)) breaker.failure(c.model.id);
          const usage = { inputTokens: sawUsage ? inTok : 0, outputTokens: sawUsage ? outTok : approxTokens("x".repeat(outChars)), costMicroUsd: 0 };
          usage.costMicroUsd = costMicroUsd(usage.inputTokens, usage.outputTokens, c.model);
          await finish(p, ctx, { c, usage, startedAt, success: false, fallbackUsed: tried > 1, attempts, errorClass: cls });
          yield { type: "error", code: "STREAM_INTERRUPTED", retryable: true, message: "stream interrupted; please retry" };
          return;
        }
        if (!sawUsage) { inTok = approxTokens((p.system ?? "") + p.messages.map((m) => m.content).join("")); outTok = approxTokens("x".repeat(outChars)); }
        breaker.success(c.model.id);
        const usage = { inputTokens: inTok, outputTokens: outTok, costMicroUsd: costMicroUsd(inTok, outTok, c.model) };
        const fallbackUsed = c !== p.candidates[0] || tried > 1;
        await finish(p, ctx, { c, usage, startedAt, success: true, fallbackUsed, attempts, errorClass: lastClass });
        yield { type: "done", usage, model: { id: c.model.id, providerModelId: c.model.providerModelId, providerId: c.provider.id }, promptVersion: p.handler.promptVersion, fallbackUsed };
        return;
      }
    }
    await finish(p, ctx, { c: null, usage: { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 }, startedAt, success: false, fallbackUsed: tried > 1, attempts, errorClass: lastClass });
    yield tried
      ? { type: "error", code: "ALL_MODELS_FAILED", retryable: true, message: "all models failed before the first token" }
      : { type: "error", code: "NO_AVAILABLE_MODEL", retryable: true, message: "all models are cooling down" };
  }

  return { run, stream, registerHandler, listTasks, breaker, repo: deps.repo, hasHandler: (k: string) => handlers.has(k), handlerFor: (k: string) => handlers.get(k) };
}

export type Gateway = ReturnType<typeof createGateway>;
