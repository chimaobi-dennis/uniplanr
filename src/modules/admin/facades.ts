/**
 * Async facades the screens call. Each prefers the real module's port (when `configureAdmin` found one) and maps its shapes onto the
 * admin row types; otherwise it serves the local in-memory implementation. `source` tells the screen which one answered so the UI
 * can say "demo data" instead of pretending.
 */
import { AppError, TaskKeys, type PaymentProviderKey, type PlanKey, type TaskKey } from "@/contracts";
import type { AdminContext } from "./guard";
import type { AdminRuntime } from "./runtime";
import type * as T from "./types";

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" ? (v as Rec) : {});
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : d);
const numv = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
export type Source = "real" | "demo";

// ───────── AI console ─────────
export interface AiConsole {
  source: Source;
  providers(): Promise<T.AiProviderRow[]>;
  models(): Promise<T.AiModelRow[]>;
  routes(): Promise<T.AiRouteRow[]>;
  drafts(): Promise<T.AiRouteRow[]>;
  settings(): Promise<T.AiSettings>;
  health(): Promise<T.AiHealthRow[]>;
  spend(g: "task" | "model" | "plan"): Promise<T.AiSpendRow[]>;
  totalSpend(): Promise<number>;
  testProvider(ctx: AdminContext, id: string): Promise<{ ok: boolean }>;
  testModel(ctx: AdminContext, i: { modelId: string; task: TaskKey }): Promise<{ passRate: number }>;
  setModelStatus(ctx: AdminContext, i: { modelId: string; status: T.AiModelRow["status"] }): Promise<void>;
  draftRoute(ctx: AdminContext, i: { task: TaskKey; primaryModelId: string; fallbackModelIds: string[]; canaryPercent?: number }): Promise<unknown>;
  promoteRoute(ctx: AdminContext, routeId: string): Promise<void>;
  rollback(ctx: AdminContext, task: string): Promise<void>;
  setKillSwitch(ctx: AdminContext, i: { scope: "global" | "model"; modelId?: string; on: boolean; reason: string }): Promise<void>;
  /** Write-only: encrypts and stores the key; nothing readable comes back. Database-backed registries only. */
  setProviderKey?(ctx: AdminContext, i: { providerId: string; key: string }): Promise<void>;
  clearProviderKey?(ctx: AdminContext, providerId: string): Promise<void>;
  /** Register a model (database-backed registries only). */
  addModel?(ctx: AdminContext, i: { providerKey: string; providerModelId: string; displayName: string; inMicro: number; outMicro: number; tools?: boolean; structuredOutput?: boolean; vision?: boolean }): Promise<void>;
}

/** A route id on the real path is `<task>@<version>`. */
const routeId = (task: string, version: number) => `${task}@${version}`;

function mapModel(m: unknown): T.AiModelRow {
  const r = rec(m); const caps = rec(r.capabilities);
  return {
    id: str(r.id), provider: (str(r.provider ?? r.providerId, "anthropic") as T.AiModelRow["provider"]), providerModelId: str(r.providerModelId), displayName: str(r.displayName, str(r.id)),
    inPerMTokMicroUsd: numv(r.priceInPerMTokMicroUsd), outPerMTokMicroUsd: numv(r.priceOutPerMTokMicroUsd), status: str(r.status, "draft") as T.AiModelRow["status"],
    tools: !!caps.tools, structuredOutput: !!(caps.structuredOutput ?? caps.json), vision: !!caps.vision, tested: {},
  };
}
function mapRoute(v: unknown, active: boolean): T.AiRouteRow {
  const r = rec(v); const c = rec(r.config ?? r);
  const po = rec(c.planOverrides); const canary = rec(c.canary);
  return {
    id: routeId(str(r.taskKey ?? r.task), numv(r.version, 1)), task: str(r.taskKey ?? r.task) as TaskKey, version: numv(r.version, 1), primaryModelId: str(c.primaryModelId),
    fallbackModelIds: Array.isArray(c.fallbackModelIds) ? (c.fallbackModelIds as string[]) : [],
    planOverrides: Object.fromEntries(Object.entries(po).map(([k, x]) => [k, str(rec(x).primaryModelId ?? x)])) as T.AiRouteRow["planOverrides"],
    canaryPercent: numv(canary.percent), updatedAt: str(r.createdAt ?? r.updatedAt), updatedBy: str(r.createdBy ?? r.updatedBy), active,
  };
}

export function aiConsole(rt: AdminRuntime): AiConsole {
  const a = rt.ext.ai; const local = rt.ai;
  if (!a?.listModels && rt.ext.repos) return aiFromRepo(rt, rt.ext.repos.ai);
  if (!a?.listModels) {
    return {
      source: "demo",
      providers: async () => local.providers(), models: async () => local.models(), routes: async () => local.routes(),
      drafts: async () => local.drafts(), settings: async () => local.settings(), health: async () => local.health(),
      spend: async (g) => local.spend(g), totalSpend: async () => local.totalSpend(),
      testProvider: async (c, id) => { const r = await local.testProvider(c, id); return { ok: !!r.ok }; },
      testModel: (c, i) => local.testModel(c, i), setModelStatus: (c, i) => local.setModelStatus(c, i), draftRoute: (c, i) => local.draftRoute(c, i),
      promoteRoute: (c, id) => local.promoteRoute(c, id), rollback: (c, t) => local.rollback(c, t), setKillSwitch: (c, i) => local.setKillSwitch(c, i),
    };
  }
  const actor = (c: AdminContext) => c.actor.userId;
  const taskKeys = async (): Promise<readonly string[]> => TaskKeys;
  return {
    source: "real",
    async providers() { return ((await a.listProviders?.()) ?? []).map((p) => { const r = rec(p); return { id: str(r.id), key: str(r.key ?? r.id) as "anthropic", name: str(r.name, str(r.id)), keyStatus: (r.keyEnvName ? "env" : "missing") as "env" | "missing" }; }); },
    async models() { return ((await a.listModels!()) ?? []).map(mapModel); },
    async routes() {
      const out: T.AiRouteRow[] = [];
      for (const t of await taskKeys()) { const vs = (await a.listRouteVersions?.(t)) ?? []; const act = vs.find((v) => rec(v).status === "active"); if (act) out.push(mapRoute(act, true)); }
      return out;
    },
    async drafts() {
      const out: T.AiRouteRow[] = [];
      for (const t of await taskKeys()) for (const v of (await a.listRouteVersions?.(t)) ?? []) if (rec(v).status === "draft") out.push(mapRoute(v, false));
      return out;
    },
    async settings() { const s = rec(await a.getSettings?.()); return { globalKillSwitch: !!s.globalKillSwitch, budgetAlertPct: 80, monthlyBudgetMicroUsd: numv(s.dailyCostCeilingMicroUsd) * 30 }; },
    async health() { const h = await a.health?.(); return (h?.models ?? []).map((m) => ({ modelId: m.modelId, calls: m.calls, errorRatePct: Math.round(m.errorRate * 1000) / 10, p95Ms: m.p95LatencyMs, breaker: "closed" as const })); },
    async spend(g) { return ((await a.usageSummary?.({ groupBy: g })) ?? []).map((r) => ({ key: r.key, costMicroUsd: r.costMicroUsd, calls: r.calls })); },
    async totalSpend() { return ((await a.usageSummary?.({ groupBy: "task" })) ?? []).reduce((x, r) => x + r.costMicroUsd, 0); },
    async testProvider(_c, id) { const r = rec(await a.testProvider?.(id)); return { ok: r.keyConfigured !== false }; },
    async testModel(c, i) { const r = rec(await a.testModel?.(actor(c), i.modelId, i.task)); const rep = rec(r.report ?? r); return { passRate: numv(rep.passRate, numv(r.passRate)) }; },
    async setModelStatus(c, i) { await a.setModelStatus?.(actor(c), i.modelId, i.status); },
    async draftRoute(c, i) { return a.draftRoute?.(actor(c), i.task, { primaryModelId: i.primaryModelId, fallbackModelIds: i.fallbackModelIds, canary: i.canaryPercent ? { modelId: i.fallbackModelIds[0] ?? i.primaryModelId, percent: i.canaryPercent } : undefined }); },
    async promoteRoute(c, id) { const [t, v] = id.split("@"); await a.promoteRoute?.(actor(c), t!, Number(v)); },
    async rollback(c, task) { await a.rollbackRoute?.(actor(c), task); },
    async setKillSwitch(c, i) { if (i.scope === "global") await a.setKillSwitch?.(actor(c), i.on, i.reason); else await a.setModelStatus?.(actor(c), i.modelId ?? "", i.on ? "disabled" : "active"); },
  };
}


/** The AI module's admin service (key sealing, resolver, real connection test), through its public entry point only. */
const aiAdmin = async () => { try { return (await import("@/modules/ai")).getAiAdmin(); } catch { return null; } };

function aiFromRepo(rt: AdminRuntime, repo: NonNullable<AdminRuntime["ext"]["repos"]>["ai"]): AiConsole {
  const actor = (c: AdminContext) => c.actor.userId;
  const target = (type: string, id: string) => ({ type, id });
  const row = (v: import("./config-repos").AiRouteVersionRec): T.AiRouteRow => ({ id: routeId(v.task, v.version), task: v.task as TaskKey, version: v.version, primaryModelId: v.primaryModelId, fallbackModelIds: v.fallbackModelIds, planOverrides: v.planOverrides as T.AiRouteRow["planOverrides"], canaryPercent: v.canaryPercent, updatedAt: v.createdAt, updatedBy: v.createdBy ?? "", active: v.active });
  const parse = (id: string) => { const [t, v] = id.split("@"); return { task: t!, version: Number(v) }; };
  return {
    source: "real",
    async providers() {
      const ai = await aiAdmin();
      return Promise.all((await repo.providers()).map(async (p) => {
        const h = ai ? await ai.keyHint(p.key) : { source: p.keySource === "stored" ? "stored" as const : "missing" as const, last4: undefined };
        return { id: p.id, key: p.key as "anthropic", name: p.name, keyStatus: h.source === "stored" ? "set" as const : h.source, last4: h.last4, lastTestAt: p.lastTestAt, lastTestOk: p.lastTestOk, lastTestReason: undefined };
      }));
    },
    async models() { return (await repo.models()).map((m) => ({ id: m.id, provider: m.providerKey as "anthropic", providerModelId: m.providerModelId, displayName: m.displayName, inPerMTokMicroUsd: m.inMicro, outPerMTokMicroUsd: m.outMicro, status: m.enabled ? "active" as const : "disabled" as const, tools: m.tools, structuredOutput: m.structuredOutput, vision: m.vision, tested: {} })); },
    async routes() { return (await repo.routeVersions()).filter((v) => v.active).map(row); },
    async drafts() { return (await repo.routeVersions()).filter((v) => v.status === "draft").map(row); },
    async settings() { const s = await repo.settings(); return { globalKillSwitch: s.globalKillSwitch, budgetAlertPct: 80, monthlyBudgetMicroUsd: (s.dailyCostCeilingMicros ?? 0) * 30 }; },
    health: async () => (await repo.health()).map((h) => ({ ...h, breaker: "closed" as const })),
    spend: (g) => repo.spend(g),
    async totalSpend() { return (await repo.spend("task")).reduce((x, r) => x + r.costMicroUsd, 0); },
    async testProvider(ctx, id) {
      const ai = await aiAdmin();
      const key = (await repo.providers()).find((p) => p.id === id)?.key;
      if (!ai || !key) throw new AppError("conflict", "The AI module is not available.");
      const r = await ai.testProvider(actor(ctx), key);
      await ctx.write("ai.provider.test", target("ai_provider", id), { after: { ok: r.ok } });
      if (!r.ok) throw new AppError("conflict", `Connection test failed: ${r.reason ?? "unknown reason"}.`);
      return { ok: true };
    },
    async setProviderKey(ctx, i) {
      const ai = await aiAdmin();
      const key = (await repo.providers()).find((p) => p.id === i.providerId)?.key;
      if (!ai || !key) throw new AppError("conflict", "The AI module is not available.");
      try { await ai.setProviderKey(actor(ctx), key, i.key); }
      catch (e) { throw new AppError("conflict", e instanceof Error ? e.message.replace(/\(UNIPLANR_MASTER_KEYS\)/, "(CRYPTO_MASTER_KEY)") : "Could not store the key."); }
      await ctx.write("ai.provider.key.set", target("ai_provider", i.providerId), { after: { set: true } }); // never the value
    },
    async clearProviderKey(ctx, providerId) {
      const ai = await aiAdmin();
      const key = (await repo.providers()).find((p) => p.id === providerId)?.key;
      if (!ai || !key) throw new AppError("conflict", "The AI module is not available.");
      await ai.clearProviderKey(actor(ctx), key);
      await ctx.write("ai.provider.key.clear", target("ai_provider", providerId), { after: { set: false } });
    },
    async testModel(ctx, i) { await ctx.write("ai.model.test", target("ai_model", i.modelId), { after: { task: i.task, note: "golden run is executed by the ai module" } }); return { passRate: 0 }; },
    async setModelStatus(ctx, i) { await repo.setModelEnabled(i.modelId, i.status === "active"); await ctx.write("ai.model.status", target("ai_model", i.modelId), { after: { status: i.status } }); },
    async draftRoute(ctx, i) { const version = await repo.draftRoute(actor(ctx), i); await ctx.write("ai.route.draft", target("ai_route", `${i.task}@${version}`), { after: { primary: i.primaryModelId, fallbacks: i.fallbackModelIds, canaryPercent: i.canaryPercent ?? 0 } }); return { id: routeId(i.task, version) }; },
    async promoteRoute(ctx, id) { const p = parse(id); await repo.promote(p.task, p.version); await ctx.write("ai.route.promote", target("ai_route", id), { after: { active: true } }); },
    async rollback(ctx, task) { const v = await repo.rollback(task); await ctx.write("ai.route.rollback", target("ai_route", task), { after: { version: v } }); },
    async setKillSwitch(ctx, i) {
      if (i.scope === "global") await repo.setGlobalKillSwitch(i.on, actor(ctx)); else await repo.setModelEnabled(i.modelId ?? "", !i.on);
      await ctx.write("ai.killswitch", target(i.scope === "global" ? "ai" : "ai_model", i.modelId ?? "global"), { after: { on: i.on } }, i.reason);
    },
    async addModel(ctx, i) { const id = await repo.addModel(i); await ctx.write("ai.model.add", target("ai_model", id), { after: { provider: i.providerKey, model: i.providerModelId } }); },
  };
}

// ───────── Billing reads ─────────
export interface BillingReads {
  source: Source;
  plans(): Promise<T.PlanConfigRow[]>;
  payments(f?: { status?: T.PaymentRow["status"]; provider?: PaymentProviderKey; q?: string }): Promise<T.PaymentRow[]>;
  providers(): Promise<T.ProviderSettings[]>;
}
export function billingReads(rt: AdminRuntime): BillingReads {
  const b = rt.ext.billing; const local = rt.billing;
  const repo = rt.ext.repos?.providers;
  if (!b?.providerStatus && repo) {
    return {
      source: "real", plans: async () => local.plans(), payments: async (f) => local.payments(f),
      async providers() {
        const rows = await repo.list();
        return local.providers().map((p) => {
          const r = rows.filter((x) => x.provider === p.key).sort((x, y) => Number(y.enabled) - Number(x.enabled))[0];
          if (!r) return { ...p, enabled: false, mode: "test" as const, lastTestAt: undefined, lastTestOk: undefined, keys: p.keys.map((k) => ({ name: k.name, set: false })) };
          return { ...p, enabled: r.enabled, mode: r.mode, priority: r.priority, lastTestAt: r.lastTestAt, lastTestOk: r.lastTestOk, keys: p.keys.map((k) => { const f = r.keys.find((x) => x.name === k.name); return { name: k.name, set: !!f?.set, last4: f?.last4, updatedAt: r.credentialsUpdatedAt }; }) };
        });
      },
    };
  }
  if (!b?.providerStatus) return { source: "demo", plans: async () => local.plans(), payments: async (f) => local.payments(f), providers: async () => local.providers() };
  return {
    source: "real",
    async plans() {
      return ((await b.listPlans?.()) ?? []).map((p) => {
        const r = rec(p); const lim = rec(r.limits); const prices = Array.isArray(r.prices) ? (r.prices as Rec[]) : [];
        const price = (period: string) => rec(prices.find((x) => x.period === period)?.price);
        const f = rec(r.features);
        return { key: str(r.key) as PlanKey, name: str(r.name), monthlyMinor: numv(price("monthly").amountMinor), seasonMinor: numv(price("season_pass").amountMinor), currency: str(price("monthly").currency, "USD"),
          documentsPerPeriod: lim.documentsPerPeriod == null ? null : numv(lim.documentsPerPeriod), aiBudgetMicroUsd: numv(lim.aiBudgetMicroUsd), smsMonthlyCap: numv(lim.smsMonthlyCap), features: Object.fromEntries(Object.entries(f).map(([k, x]) => [k, !!x])), providerPriceIds: {} };
      });
    },
    async payments(f) {
      return ((await b.listOrders?.({ status: f?.status, provider: f?.provider })) ?? []).map((o) => {
        const r = rec(o); const amt = rec(r.amount);
        return { id: str(r.id), userId: str(r.userId), userEmail: str(r.userEmail, str(r.userId)), plan: str(r.plan, "pro") as PlanKey, provider: str(r.provider) as PaymentProviderKey, status: str(r.status, "pending") as T.PaymentRow["status"],
          amountMinor: numv(amt.amountMinor), currency: str(amt.currency, "USD"), refundedMinor: numv(r.refundedMinor), createdAt: str(r.createdAt), providerRef: str(r.providerRef) };
      }).filter((p) => !f?.q || p.userEmail.includes(f.q) || p.id === f.q);
    },
    async providers() {
      // Masked status only (never keys). Shape: array or record keyed by provider; merge onto the local settings skeleton.
      const raw = await b.providerStatus!(); const entries: [string, Rec][] = Array.isArray(raw) ? (raw as Rec[]).map((x) => [str(x.provider ?? x.key), x]) : Object.entries(rec(raw)).map(([k, v]) => [k, rec(v)]);
      return local.providers().map((p) => {
        const st = entries.find(([k]) => k === p.key)?.[1]; if (!st) return p;
        const hint = st.hint ?? st.last4; const set = st.source === "env" || st.source === "store" || st.configured === true;
        return { ...p, enabled: st.enabled == null ? p.enabled : !!st.enabled, mode: (st.mode === "live" ? "live" : st.mode === "test" ? "test" : p.mode),
          keys: p.keys.map((k) => ({ ...k, set, last4: typeof hint === "string" ? hint.slice(-4) : undefined })) };
      });
    },
  };
}
