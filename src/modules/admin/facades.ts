/**
 * Async facades the screens call. Each prefers the real module's port (when `configureAdmin` found one) and maps its shapes onto the
 * admin row types; otherwise it serves the local in-memory implementation. `source` tells the screen which one answered so the UI
 * can say "demo data" instead of pretending.
 */
import { TaskKeys, type PaymentProviderKey, type PlanKey, type TaskKey } from "@/contracts";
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

// ───────── Billing reads ─────────
export interface BillingReads {
  source: Source;
  plans(): Promise<T.PlanConfigRow[]>;
  payments(f?: { status?: T.PaymentRow["status"]; provider?: PaymentProviderKey; q?: string }): Promise<T.PaymentRow[]>;
  providers(): Promise<T.ProviderSettings[]>;
}
export function billingReads(rt: AdminRuntime): BillingReads {
  const b = rt.ext.billing; const local = rt.billing;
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
