import { readFile } from "node:fs/promises";
import { z } from "zod";
import { GatewayError } from "./errors";
import { decrypt, parseEnvelope, type Keyring } from "@/lib/crypto";
import { sealProviderKey } from "./credentials";
import type { AdapterResolver } from "./adapters/types";
import type { Gateway } from "./gateway";
import { getTask } from "./tasks";
import {
  capabilitiesSchema, modelRecordSchema, providerRecordSchema, routeConfigSchema,
  type GatewaySettings, type ModelRecord, type ProviderRecord, type RouteConfig, type RouteVersion, type TestReport, type UsageRecord,
} from "./types";
import { referencedModelIds, validateRouteConfig } from "./registry/validate";
import type { UsageFilter } from "./registry/repository";

export interface GoldenCase { id: string; input: unknown; expected: unknown; tags?: string[]; meta?: Record<string, unknown> }
export type GoldenSource = (taskKey: string) => Promise<GoldenCase[]>;

/** Reads WS-Q's dataset format (JSONL: {id,input,expected,tags,meta}) and keeps rows whose meta.task is the task. */
export function jsonlGoldenSource(path: string): GoldenSource {
  return async (taskKey) => {
    const raw = await readFile(path, "utf8").catch(() => "");
    return raw.split("\n").filter(Boolean).map((l) => JSON.parse(l) as GoldenCase).filter((c) => c.meta?.task === taskKey);
  };
}

/** Shape of OpenRouter's GET /api/v1/models response (the parts we use). */
export const openRouterModelsSchema = z.object({
  data: z.array(z.object({
    id: z.string(),
    name: z.string().optional(),
    context_length: z.number().optional(),
    pricing: z.object({ prompt: z.string().or(z.number()), completion: z.string().or(z.number()) }),
    supported_parameters: z.array(z.string()).default([]),
    architecture: z.object({ input_modalities: z.array(z.string()).default([]) }).optional(),
    top_provider: z.object({ max_completion_tokens: z.number().nullable().optional() }).optional(),
  })),
});

export interface AdminDeps {
  gateway: Gateway;
  golden: GoldenSource;
  now?: () => number;
  /** Resolves real adapters (env var or encrypted key). Needed for testProvider and live model tests. */
  resolveAdapter?: AdapterResolver & { invalidate?(id?: string): void };
  /** Keyring for encrypting pasted provider keys (UNIPLANR_MASTER_KEYS). */
  keyring?: () => Keyring | null;
  /** Minimum golden pass rate before a changed primary may go live. */
  minPassRate?: number;
}

const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;
/** Free-text answers: `{ contains, excludes }` word lists (case-insensitive). Null when `expected` is not that shape. */
export function textScore(output: unknown, expected: unknown): number | null {
  if (typeof output !== "string" || expected === null || typeof expected !== "object" || Array.isArray(expected)) return null;
  const e = expected as { contains?: unknown; excludes?: unknown };
  if (!Array.isArray(e.contains) && !Array.isArray(e.excludes)) return null;
  const text = output.toLowerCase();
  if (!text.trim()) return 0;
  const has = (w: unknown) => typeof w === "string" && text.includes(w.toLowerCase());
  return (Array.isArray(e.contains) ? e.contains.every(has) : true) && (Array.isArray(e.excludes) ? !e.excludes.some(has) : true) ? 1 : 0;
}
const subset = (out: unknown, exp: unknown): boolean => {
  if (exp === null || typeof exp !== "object") return out === exp;
  if (out === null || typeof out !== "object") return false;
  if (Array.isArray(exp)) return Array.isArray(out) && exp.length === out.length && exp.every((e, i) => subset(out[i], e));
  return Object.entries(exp).every(([k, v]) => subset((out as Record<string, unknown>)[k], v));
};
const pct = (xs: number[], q: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]! : 0);

export function createAiAdmin(deps: AdminDeps) {
  const { gateway, golden } = deps;
  const repo = gateway.repo;
  const now = deps.now ?? Date.now;
  const minPassRate = deps.minPassRate ?? 0.8;
  const audit = (actor: string, action: string, target: string, before?: unknown, after?: unknown) =>
    repo.appendAudit({ at: new Date(now()).toISOString(), actor, action, target, before, after });

  // ───────── providers ─────────
  async function upsertProvider(actor: string, input: ProviderRecord) {
    const p = providerRecordSchema.parse(input);
    if (p.keyEnvName !== null && !ENV_NAME.test(p.keyEnvName)) throw new GatewayError("INVALID_INPUT", "keyEnvName must be an environment variable NAME (A-Z, 0-9, _), never a key");
    const before = await repo.getProvider(p.id);
    await repo.upsertProvider(p);
    await audit(actor, "ai.provider.upsert", p.id, before, p);
    return p;
  }
  /** Store a provider key, encrypted, write-only. The plaintext is never returned, logged or audited. */
  async function setProviderKey(actor: string, providerId: string, plaintext: string) {
    const ring = deps.keyring?.() ?? null;
    if (!ring) throw new GatewayError("INVALID_INPUT", "encryption keyring is not configured (UNIPLANR_MASTER_KEYS)");
    if (!(await repo.getProvider(providerId))) throw new GatewayError("INVALID_INPUT", "unknown provider");
    const key = plaintext.trim();
    if (key.length < 8) throw new GatewayError("INVALID_INPUT", "key looks too short");
    await repo.setProviderCredential(providerId, sealProviderKey(providerId, key, ring));
    deps.resolveAdapter?.invalidate?.(providerId);
    // Read-after-write: the row must exist and decrypt with the current keyring, or the owner is told now rather than at the first test.
    const back = await repo.getProviderCredential(providerId);
    let readable = false;
    if (back) { try { readable = decrypt(parseEnvelope(back.ciphertext), `ai.provider:${providerId}`, ring).endsWith(key.slice(-4)); } catch { readable = false; } }
    if (!readable) throw new GatewayError("INVALID_INPUT", "The key was not saved: it could not be read back from the database. Check CRYPTO_MASTER_KEY and try again.");
    await audit(actor, "ai.provider.key.set", providerId);
  }
  async function clearProviderKey(actor: string, providerId: string) {
    await repo.setProviderCredential(providerId, null);
    deps.resolveAdapter?.invalidate?.(providerId);
    await audit(actor, "ai.provider.key.clear", providerId);
  }
  /** Where a provider's key comes from and its last 4 characters. Never returns more than that. */
  async function keyHint(providerId: string): Promise<{ source: "env" | "stored" | "missing"; last4?: string }> {
    const p = await repo.getProvider(providerId);
    if (!p) return { source: "missing" };
    const fromEnv = p.keyEnvName ? process.env[p.keyEnvName] : undefined;
    if (fromEnv) return { source: "env", last4: fromEnv.slice(-4) };
    const stored = await repo.getProviderCredential(providerId);
    const ring = deps.keyring?.() ?? null;
    if (stored && ring) { try { return { source: "stored", last4: decrypt(parseEnvelope(stored.ciphertext), `ai.provider:${providerId}`, ring).slice(-4) }; } catch { /* unreadable: treat as missing */ } }
    return { source: "missing" };
  }
  /** Connection test: resolves a real adapter (env var or stored key) and sends a tiny request. Never echoes the key. */
  async function testProvider(actor: string, providerId: string, providerModelId?: string) {
    const p = await repo.getProvider(providerId);
    if (!p) throw new GatewayError("INVALID_INPUT", "unknown provider");
    const adapter = await deps.resolveAdapter?.(p);
    const keyConfigured = !!adapter;
    let ok = false; let reason: string | undefined;
    if (!adapter) reason = "no API key configured (set the env var or paste a key)";
    else {
      const model = providerModelId ?? (await repo.listModels()).find((m) => m.providerId === providerId && m.status !== "disabled")?.providerModelId;
      if (!model) reason = "add a model first";
      else if (!adapter.ping) reason = "adapter has no ping";
      else { try { await adapter.ping(model, p.retention); ok = true; } catch (e) { reason = `provider rejected the request (${(e as { statusCode?: number }).statusCode ?? "error"})`; } }
    }
    await repo.recordProviderTest(providerId, ok, new Date(now()).toISOString());
    await audit(actor, "ai.provider.test", providerId, undefined, { ok });
    return { providerId, keyConfigured, ok, reason };
  }

  // ───────── models ─────────
  async function createModel(actor: string, input: Omit<ModelRecord, "status" | "lastHealthAt"> & Partial<Pick<ModelRecord, "status">>) {
    const m = modelRecordSchema.parse({ status: "draft", lastHealthAt: null, ...input });
    if (await repo.getModel(m.id)) throw new GatewayError("INVALID_INPUT", `model ${m.id} exists`);
    if (!(await repo.getProvider(m.providerId))) throw new GatewayError("INVALID_INPUT", "unknown provider");
    await repo.upsertModel(m);
    await audit(actor, "ai.model.create", m.id, undefined, m);
    return m;
  }
  async function updateModel(actor: string, id: string, patch: Partial<Pick<ModelRecord, "displayName" | "capabilities" | "priceInPerMTokMicroUsd" | "priceOutPerMTokMicroUsd">>) {
    const before = await repo.getModel(id);
    if (!before) throw new GatewayError("INVALID_INPUT", "unknown model");
    if (patch.capabilities) capabilitiesSchema.parse(patch.capabilities);
    const after = modelRecordSchema.parse({ ...before, ...patch });
    await repo.upsertModel(after);
    await audit(actor, "ai.model.update", id, before, after);
    return after;
  }
  /** Takes effect on the very next call (the gateway reads the registry per call, no cache). */
  async function setModelStatus(actor: string, id: string, status: ModelRecord["status"]) {
    const before = await repo.getModel(id);
    if (!before) throw new GatewayError("INVALID_INPUT", "unknown model");
    if (status === "active") {
      // A draft may only go live as a primary after a passing golden run (see promoteRoute); activation itself just enables it.
    }
    await repo.upsertModel({ ...before, status });
    await audit(actor, "ai.model.status", id, before.status, status);
  }

  /** Pull OpenRouter's catalogue into the registry as DRAFT rows. Existing rows keep status; price/capabilities refresh. */
  async function syncOpenRouterModels(actor: string, providerId: string, fetchModels: () => Promise<unknown>) {
    const provider = await repo.getProvider(providerId);
    if (!provider || provider.kind !== "openrouter") throw new GatewayError("INVALID_INPUT", "provider is not an openrouter provider");
    const parsed = openRouterModelsSchema.parse(await fetchModels());
    const existing = new Map((await repo.listModels()).filter((m) => m.providerId === providerId).map((m) => [m.providerModelId, m]));
    let created = 0, updated = 0, skipped = 0;
    for (const r of parsed.data) {
      const vendor = r.id.split("/")[0] ?? "";
      if (!provider.vendorAllowList.includes(vendor)) { skipped++; continue; }
      const toMicro = (v: string | number) => Math.round(Number(v) * 1_000_000 * 1_000_000); // USD/token -> micro-USD/Mtok
      const caps = {
        tools: r.supported_parameters.includes("tools"),
        structuredOutput: r.supported_parameters.includes("structured_outputs") || r.supported_parameters.includes("response_format"),
        vision: r.architecture?.input_modalities.includes("image") ?? false,
        contextWindow: r.context_length ?? 8192,
        maxOutput: r.top_provider?.max_completion_tokens ?? Math.min(r.context_length ?? 4096, 8192),
      };
      const prev = existing.get(r.id);
      const rec = modelRecordSchema.parse({
        id: prev?.id ?? `or:${r.id}`, providerId, providerModelId: r.id, displayName: r.name ?? r.id, capabilities: caps,
        priceInPerMTokMicroUsd: toMicro(r.pricing.prompt), priceOutPerMTokMicroUsd: toMicro(r.pricing.completion),
        status: prev?.status ?? "draft", lastHealthAt: prev?.lastHealthAt ?? null,
      });
      await repo.upsertModel(rec);
      if (prev) updated++; else created++;
    }
    await audit(actor, "ai.models.sync", providerId, undefined, { created, updated, skipped });
    return { created, updated, skipped };
  }

  // ───────── test before activate ─────────
  async function runGolden(modelId: string, taskKey: string, cases: GoldenCase[]) {
    const handler = gateway.handlerFor(taskKey);
    if (!handler) throw new GatewayError("NO_HANDLER", `no handler for ${taskKey}`);
    let passed = 0, cost = 0;
    const lat: number[] = [];
    for (const c of cases) {
      const t0 = now();
      try {
        const r = await gateway.run(taskKey, c.input, {}, { forceModelId: modelId });
        cost += r.usage.costMicroUsd;
        const s = handler.score ? handler.score(r.output as never, c.expected) : textScore(r.output, c.expected) ?? (subset(r.output, c.expected) ? 1 : 0);
        if (s >= 0.5) passed++;
      } catch { /* a failed call is a failed case */ }
      lat.push(now() - t0);
    }
    return { cases: cases.length, passed, passRate: cases.length ? passed / cases.length : 0, costMicroUsd: cost, p50LatencyMs: pct(lat, 0.5), p95LatencyMs: pct(lat, 0.95) };
  }

  async function testModel(actor: string, modelId: string, taskKey: string): Promise<TestReport> {
    if (!getTask(taskKey)) throw new GatewayError("UNKNOWN_TASK", taskKey);
    const cases = await golden(taskKey);
    if (!cases.length) throw new GatewayError("INVALID_INPUT", `no golden set for ${taskKey}`);
    const mine = await runGolden(modelId, taskKey, cases);
    let baseline: TestReport["baseline"];
    const active = await repo.getActiveRoute(taskKey);
    if (active && active.config.primary !== modelId) {
      const b = await runGolden(active.config.primary, taskKey, cases);
      baseline = { modelId: active.config.primary, passRate: b.passRate, costMicroUsd: b.costMicroUsd, p50LatencyMs: b.p50LatencyMs, p95LatencyMs: b.p95LatencyMs };
    }
    const report: TestReport = { modelId, taskKey, at: new Date(now()).toISOString(), ...mine, baseline };
    await repo.saveTestReport(report);
    await audit(actor, "ai.model.test", `${modelId}:${taskKey}`, undefined, { passRate: report.passRate });
    return report;
  }

  // ───────── routes ─────────
  async function draftRoute(actor: string, taskKey: string, config: RouteConfig, note = "") {
    const cfg = routeConfigSchema.parse(config);
    const issues = validateRouteConfig(taskKey, cfg, await repo.listModels());
    const blocking = issues.filter((i) => i.problem !== "disabled_model");
    if (blocking.length) throw new GatewayError("ROUTE_INVALID", `route rejected: ${blocking.map((i) => `${i.modelId}: ${i.detail}`).join("; ")}`, blocking);
    const v = await repo.addRouteVersion({ taskKey, config: cfg, createdBy: actor, note, status: "draft" });
    await audit(actor, "ai.route.draft", `${taskKey}@${v.version}`, undefined, cfg);
    return v;
  }

  async function promoteRoute(actor: string, taskKey: string, version: number, opts: { force?: boolean; reason?: string } = {}) {
    const versions = await repo.listRouteVersions(taskKey);
    const target = versions.find((v) => v.version === version);
    if (!target) throw new GatewayError("INVALID_INPUT", "unknown route version");
    const models = await repo.listModels();
    const issues = validateRouteConfig(taskKey, target.config, models);
    if (issues.length) throw new GatewayError("ROUTE_INVALID", "route has problems", issues);
    const active = versions.find((v) => v.status === "active");
    // Every model that is new to the task (not already in the live route) must have passed the golden set.
    const live = new Set(active ? referencedModelIds(active.config) : []);
    for (const id of referencedModelIds(target.config).filter((m) => !live.has(m))) {
      const rep = await repo.latestTestReport(id, taskKey);
      const m = models.find((x) => x.id === id);
      if (m?.status === "draft" && !opts.force) throw new GatewayError("ROUTE_INVALID", `model ${id} is still draft: activate it first`);
      if (id === target.config.primary && (!rep || rep.passRate < minPassRate) && !opts.force)
        throw new GatewayError("ROUTE_INVALID", `primary ${id} has no passing golden test (>= ${minPassRate}) for ${taskKey}`);
    }
    if (opts.force && !opts.reason) throw new GatewayError("INVALID_INPUT", "force requires a reason");
    await repo.activateRouteVersion(taskKey, version);
    await audit(actor, "ai.route.promote", `${taskKey}@${version}`, active?.version, { reason: opts.reason ?? null });
  }

  /** One-click rollback: re-activate the most recent superseded version (or a specific one). */
  async function rollbackRoute(actor: string, taskKey: string, toVersion?: number) {
    const versions = await repo.listRouteVersions(taskKey);
    const active = versions.find((v) => v.status === "active");
    const target = toVersion
      ? versions.find((v) => v.version === toVersion)
      : versions.filter((v) => v.status === "superseded").sort((a, b) => (b.activatedAt ?? "").localeCompare(a.activatedAt ?? "") || b.version - a.version)[0];
    if (!target) throw new GatewayError("INVALID_INPUT", "nothing to roll back to");
    await repo.activateRouteVersion(taskKey, target.version);
    await audit(actor, "ai.route.rollback", taskKey, active?.version, target.version);
    return target;
  }

  // ───────── settings ─────────
  async function updateSettings(actor: string, patch: Partial<GatewaySettings>) {
    const before = await repo.getSettings();
    const after = { ...before, ...patch };
    if (after.debugSample.enabled) {
      const max = now() + 60 * 60_000;
      const exp = after.debugSample.expiresAt ? Date.parse(after.debugSample.expiresAt) : max;
      after.debugSample = { ...after.debugSample, expiresAt: new Date(Math.min(exp, max)).toISOString() }; // time-boxed: 1h max
    }
    await repo.saveSettings(after);
    await audit(actor, "ai.settings", "gateway", before, after);
    return after;
  }
  const setKillSwitch = (actor: string, on: boolean) => updateSettings(actor, { globalKillSwitch: on });

  // ───────── health and usage ─────────
  async function usageSummary(f: UsageFilter & { groupBy: "task" | "model" | "plan" | "provider" }) {
    const rows = await repo.queryUsage(f);
    const key = (u: UsageRecord) => (f.groupBy === "task" ? u.taskKey : f.groupBy === "model" ? u.modelId : f.groupBy === "plan" ? u.plan : u.providerId) ?? "unknown";
    const g = new Map<string, { key: string; calls: number; errors: number; inputTokens: number; outputTokens: number; costMicroUsd: number }>();
    for (const u of rows) {
      const k = key(u);
      const e = g.get(k) ?? { key: k, calls: 0, errors: 0, inputTokens: 0, outputTokens: 0, costMicroUsd: 0 };
      e.calls++; if (!u.success) e.errors++;
      e.inputTokens += u.inputTokens; e.outputTokens += u.outputTokens; e.costMicroUsd += u.costMicroUsd;
      g.set(k, e);
    }
    return [...g.values()].sort((a, b) => b.costMicroUsd - a.costMicroUsd);
  }

  async function health(sinceMs = 24 * 3600_000) {
    const since = new Date(now() - sinceMs).toISOString();
    const rows = await repo.queryUsage({ since });
    const byModel = new Map<string, UsageRecord[]>();
    for (const u of rows) if (u.modelId) byModel.set(u.modelId, [...(byModel.get(u.modelId) ?? []), u]);
    const models = [...byModel.entries()].map(([modelId, us]) => ({
      modelId, calls: us.length, errorRate: us.filter((u) => !u.success).length / us.length,
      p95LatencyMs: pct(us.map((u) => u.latencyMs), 0.95), spendMicroUsd: us.reduce((a, u) => a + u.costMicroUsd, 0),
    }));
    return { since, models, breakers: gateway.breaker.snapshot(), failedCalls: rows.filter((u) => !u.success).length };
  }

  return {
    listProviders: () => repo.listProviders(), upsertProvider, testProvider, setProviderKey, clearProviderKey, keyHint,
    listModels: () => repo.listModels(), createModel, updateModel, setModelStatus, syncOpenRouterModels, testModel,
    listRouteVersions: (t: string) => repo.listRouteVersions(t), draftRoute, promoteRoute, rollbackRoute,
    getSettings: () => repo.getSettings(), updateSettings, setKillSwitch,
    usageSummary, health, listAudit: () => repo.listAudit(), listDebugSamples: () => repo.listDebugSamples(),
  };
}
export type AiAdmin = ReturnType<typeof createAiAdmin>;
export type { RouteVersion };
