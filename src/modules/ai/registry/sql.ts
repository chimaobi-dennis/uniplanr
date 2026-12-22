import { createHash } from "node:crypto";
import { DEFAULT_SETTINGS } from "../types";
import type { GatewaySettings, ModelRecord, ProviderRecord, RouteConfig, RouteVersion, TestReport, UsageRecord } from "../types";
import type { AiRegistryRepository, DebugSample, UsageFilter } from "./repository";
import type { SqlPort } from "./sql-port";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (s: string | null | undefined): s is string => !!s && UUID.test(s);
/** Stable uuid for human-readable ids (seed data, fakes); real uuids pass through. */
export function idFor(id: string): string {
  if (isUuid(id)) return id;
  const h = createHash("sha1").update(`uniplanr-ai:${id}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : "");
const json = (v: unknown) => JSON.stringify(v ?? null);
const parse = <T>(v: unknown, fallback: T): T => (v === null || v === undefined ? fallback : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

type Row = Record<string, unknown>;

/**
 * Registry on WS-A's tables (ai_provider, ai_model, ai_route, ai_route_version, ai_usage, ai_test_report,
 * ai_settings, ai_debug_sample, audit_log). Storage notes:
 *  - provider id (domain) = ai_provider.key; model/route ids = uuids (deterministic uuid for non-uuid ids).
 *  - ai_model_status has only enabled|disabled, so the full status (draft|active|disabled|deprecated) lives in capabilities._status.
 *  - canary model id and creator label live in ai_route_version.params (_canary, _createdBy): no columns for them.
 */
export class SqlAiRegistry implements AiRegistryRepository {
  constructor(private readonly sql: SqlPort) {}

  // ───────── providers ─────────
  private provider(r: Row): ProviderRecord {
    const key = String(r.key);
    return {
      id: key, kind: key === "anthropic" || key === "openrouter" || key === "fake" ? key : "openrouter", name: String(r.name),
      keyEnvName: (r.credential_env_var as string | null) ?? null, status: r.enabled ? "active" : "disabled",
      retention: { zeroRetention: !!r.zero_retention, noTraining: !!r.no_training },
      vendorAllowList: (r.vendor_allow_list as string[] | null) ?? [],
    };
  }
  async listProviders() { return (await this.sql.query<Row>("SELECT * FROM ai_provider ORDER BY key")).map((r) => this.provider(r)); }
  async getProvider(id: string) { const [r] = await this.sql.query<Row>("SELECT * FROM ai_provider WHERE key = $1", [id]); return r ? this.provider(r) : null; }
  async upsertProvider(p: ProviderRecord) {
    await this.sql.query(
      `INSERT INTO ai_provider (id, key, name, enabled, credential_env_var, zero_retention, no_training, vendor_allow_list, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::text[], now())
       ON CONFLICT (key) DO UPDATE SET name=$3, enabled=$4, credential_env_var=$5, zero_retention=$6, no_training=$7, vendor_allow_list=$8::text[], updated_at=now()`,
      [idFor(`provider:${p.id}`), p.id, p.name, p.status === "active", p.keyEnvName, p.retention.zeroRetention, p.retention.noTraining, p.vendorAllowList],
    );
  }
  async setProviderCredential(id: string, c: { ciphertext: string; keyId: string } | null) {
    await this.sql.query("UPDATE ai_provider SET credential_ciphertext = $2, key_id = $3, updated_at = now() WHERE key = $1", [id, c ? Buffer.from(c.ciphertext, "utf8") : null, c?.keyId ?? null]);
  }
  async getProviderCredential(id: string) {
    const [r] = await this.sql.query<Row>("SELECT credential_ciphertext, key_id FROM ai_provider WHERE key = $1", [id]);
    if (!r?.credential_ciphertext || !r.key_id) return null;
    const raw = r.credential_ciphertext as Uint8Array | string;
    return { ciphertext: typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8"), keyId: String(r.key_id) };
  }
  async recordProviderTest(id: string, ok: boolean, at: string) {
    await this.sql.query("UPDATE ai_provider SET last_tested_at = $2, last_test_ok = $3 WHERE key = $1", [id, at, ok]);
  }

  // ───────── models ─────────
  private model(r: Row): ModelRecord {
    const caps = parse<Record<string, unknown>>(r.capabilities, {});
    const { _status, ...c } = caps;
    const status = (_status as ModelRecord["status"] | undefined) ?? (r.status === "enabled" ? "active" : "disabled");
    return {
      id: String(r.id), providerId: String(r.provider_key), providerModelId: String(r.model_id), displayName: String(r.display_name),
      capabilities: { tools: false, structuredOutput: false, vision: false, contextWindow: num(r.context_window) || 8192, maxOutput: 4096, ...c } as ModelRecord["capabilities"],
      priceInPerMTokMicroUsd: num(r.input_price_micros), priceOutPerMTokMicroUsd: num(r.output_price_micros), status,
      lastHealthAt: null,
    };
  }
  private readonly modelSelect = "SELECT m.*, p.key AS provider_key FROM ai_model m JOIN ai_provider p ON p.id = m.provider_id";
  async listModels() { return (await this.sql.query<Row>(`${this.modelSelect} ORDER BY m.display_name`)).map((r) => this.model(r)); }
  async getModel(id: string) { const [r] = await this.sql.query<Row>(`${this.modelSelect} WHERE m.id = $1`, [idFor(id)]); return r ? this.model(r) : null; }
  async upsertModel(m: ModelRecord) {
    const [p] = await this.sql.query<Row>("SELECT id FROM ai_provider WHERE key = $1", [m.providerId]);
    if (!p) throw new Error(`unknown provider ${m.providerId}`);
    const [existing] = await this.sql.query<Row>("SELECT id FROM ai_model WHERE provider_id = $1 AND model_id = $2", [p.id, m.providerModelId]);
    const id = (existing?.id as string | undefined) ?? idFor(m.id);
    const caps = { ...m.capabilities, _status: m.status };
    await this.sql.query(
      `INSERT INTO ai_model (id, provider_id, model_id, display_name, status, input_price_micros, output_price_micros, context_window, capabilities, updated_at)
       VALUES ($1,$2,$3,$4,$5::ai_model_status,$6,$7,$8,$9::jsonb, now())
       ON CONFLICT (id) DO UPDATE SET display_name=$4, status=$5::ai_model_status, input_price_micros=$6, output_price_micros=$7, context_window=$8, capabilities=$9::jsonb, updated_at=now()`,
      [id, p.id, m.providerModelId, m.displayName, m.status === "active" || m.status === "deprecated" ? "enabled" : "disabled", m.priceInPerMTokMicroUsd, m.priceOutPerMTokMicroUsd, m.capabilities.contextWindow, json(caps)],
    );
  }

  // ───────── routes ─────────
  private mapChain(c: { primary: string; fallbacks: string[] }) { return { primary: idFor(c.primary), fallbacks: c.fallbacks.map(idFor) }; }
  private route(r: Row): RouteVersion {
    const params = parse<Record<string, unknown>>(r.params, {});
    const { _canary, _createdBy, ...p } = params;
    const overrides = parse<RouteConfig["planOverrides"]>(r.plan_overrides, {});
    const canary = r.canary_percent !== null && r.canary_percent !== undefined && _canary
      ? { modelId: (_canary as { modelId: string }).modelId, percent: num(r.canary_percent) } : undefined;
    return {
      taskKey: String(r.task_key), version: num(r.version), status: r.status as RouteVersion["status"],
      config: { primary: String(r.primary_model_id), fallbacks: (r.fallback_model_ids as string[] | null) ?? [], params: p as RouteConfig["params"], planOverrides: overrides, ...(canary ? { canary } : {}) },
      createdAt: iso(r.created_at), activatedAt: r.activated_at ? iso(r.activated_at) : undefined, createdBy: (r.created_by as string | null) ?? (_createdBy as string | undefined) ?? "", note: (r.note as string | null) ?? "",
    };
  }
  private readonly routeSelect = "SELECT v.*, r.task_key FROM ai_route_version v JOIN ai_route r ON r.id = v.route_id";
  async getActiveRoute(taskKey: string) {
    const [r] = await this.sql.query<Row>(`${this.routeSelect} WHERE r.task_key = $1 AND v.status = 'active'`, [taskKey]);
    return r ? this.route(r) : null;
  }
  async listRouteVersions(taskKey: string) { return (await this.sql.query<Row>(`${this.routeSelect} WHERE r.task_key = $1 ORDER BY v.version DESC`, [taskKey])).map((r) => this.route(r)); }
  async listActiveRoutes() { return (await this.sql.query<Row>(`${this.routeSelect} WHERE v.status = 'active'`)).map((r) => this.route(r)); }

  async addRouteVersion(input: Parameters<AiRegistryRepository["addRouteVersion"]>[0]) {
    await this.sql.query("INSERT INTO ai_route (id, task_key, updated_at) VALUES ($1,$2, now()) ON CONFLICT (task_key) DO NOTHING", [idFor(`route:${input.taskKey}`), input.taskKey]);
    const [route] = await this.sql.query<Row>("SELECT id FROM ai_route WHERE task_key = $1", [input.taskKey]);
    const [mx] = await this.sql.query<Row>("SELECT COALESCE(MAX(version),0) AS v FROM ai_route_version WHERE route_id = $1", [route!.id]);
    const version = num(mx!.v) + 1;
    const c = input.config;
    const main = this.mapChain(c);
    const overrides = Object.fromEntries(Object.entries(c.planOverrides).map(([k, v]) => [k, this.mapChain(v!)]));
    const params = { ...c.params, ...(c.canary ? { _canary: { modelId: idFor(c.canary.modelId) } } : {}), ...(isUuid(input.createdBy) ? {} : { _createdBy: input.createdBy }) };
    await this.sql.query(
      `INSERT INTO ai_route_version (id, route_id, version, status, primary_model_id, fallback_model_ids, params, plan_overrides, canary_percent, note, created_by)
       VALUES ($1,$2,$3,$4::route_version_status,$5,$6::text[],$7::jsonb,$8::jsonb,$9,$10,$11)`,
      [crypto.randomUUID(), route!.id, version, input.status, main.primary, main.fallbacks, json(params), json(overrides), c.canary ? Math.round(c.canary.percent) : null, input.note, isUuid(input.createdBy) ? input.createdBy : null],
    );
    const [row] = await this.sql.query<Row>(`${this.routeSelect} WHERE r.task_key = $1 AND v.version = $2`, [input.taskKey, version]);
    return this.route(row!);
  }
  async setRouteVersionStatus(taskKey: string, version: number, status: RouteVersion["status"]) {
    await this.sql.query("UPDATE ai_route_version SET status = $3::route_version_status WHERE version = $2 AND route_id = (SELECT id FROM ai_route WHERE task_key = $1)", [taskKey, version, status]);
  }
  async activateRouteVersion(taskKey: string, version: number) {
    const [t] = await this.sql.query<Row>(`${this.routeSelect} WHERE r.task_key = $1 AND v.version = $2`, [taskKey, version]);
    if (!t) throw new Error(`route ${taskKey} v${version} not found`);
    await this.sql.query("UPDATE ai_route_version SET status = 'superseded' WHERE route_id = $1 AND status = 'active'", [t.route_id]);
    await this.sql.query("UPDATE ai_route_version SET status = 'active', activated_at = now() WHERE id = $1", [t.id]);
    await this.sql.query("UPDATE ai_route SET active_version_id = $2, updated_at = now() WHERE id = $1", [t.route_id, t.id]);
  }

  // ───────── usage ─────────
  async appendUsage(u: UsageRecord) {
    await this.sql.query(
      `INSERT INTO ai_usage (user_id, task_key, model_id, route_version_id, plan_key, conversation_id, input_tokens, output_tokens, cost_micros, latency_ms, status, fallback_used, prompt_version, provider_id, attempts, error_class, created_at)
       VALUES ($1,$2,$3,(SELECT v.id FROM ai_route_version v JOIN ai_route r ON r.id=v.route_id WHERE r.task_key=$2 AND v.version=$4),$5,$6,$7,$8,$9,$10,$11,$12,$13,(SELECT id FROM ai_provider WHERE key=$14),$15,$16,$17)`,
      [isUuid(u.userId) ? u.userId : null, u.taskKey, u.modelId ? idFor(u.modelId) : null, u.routeVersion ?? 0, u.plan, null, u.inputTokens, u.outputTokens, u.costMicroUsd, u.latencyMs,
       u.success ? (u.fallbackUsed ? "fallback" : "ok") : "error", u.fallbackUsed, u.promptVersion, u.providerId, u.attempts, u.errorClass, u.at],
    );
  }
  async queryUsage(f: UsageFilter = {}) {
    const where: string[] = []; const p: unknown[] = [];
    const add = (cond: string, v: unknown) => { p.push(v); where.push(cond.replace("?", `$${p.length}`)); };
    if (f.since) add("u.created_at >= ?", f.since);
    if (f.until) add("u.created_at < ?", f.until);
    if (f.taskKey) add("u.task_key = ?", f.taskKey);
    if (f.modelId) add("u.model_id = ?", idFor(f.modelId));
    if (f.userId && isUuid(f.userId)) add("u.user_id = ?", f.userId);
    if (f.plan) add("u.plan_key = ?", f.plan);
    const rows = await this.sql.query<Row>(
      `SELECT u.*, p.key AS provider_key, v.version AS route_version FROM ai_usage u LEFT JOIN ai_provider p ON p.id = u.provider_id LEFT JOIN ai_route_version v ON v.id = u.route_version_id
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY u.created_at`, p);
    return rows.map((r): UsageRecord => ({
      id: String(r.id), at: iso(r.created_at), taskKey: String(r.task_key), modelId: (r.model_id as string | null) ?? null, providerId: (r.provider_key as string | null) ?? null,
      userId: (r.user_id as string | null) ?? null, plan: (r.plan_key as UsageRecord["plan"]) ?? null, inputTokens: num(r.input_tokens), outputTokens: num(r.output_tokens),
      costMicroUsd: num(r.cost_micros), latencyMs: num(r.latency_ms), success: r.status !== "error", fallbackUsed: !!r.fallback_used, attempts: num(r.attempts) || 1,
      errorClass: (r.error_class as string | null) ?? null, routeVersion: r.route_version === null || r.route_version === undefined ? null : num(r.route_version), promptVersion: (r.prompt_version as string | null) ?? null,
    }));
  }

  // ───────── test reports, settings, samples, audit ─────────
  async saveTestReport(r: TestReport) {
    await this.sql.query(
      "INSERT INTO ai_test_report (id, model_id, task_key, cases, passed, pass_rate, cost_micros, p50_ms, p95_ms, baseline, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)",
      [crypto.randomUUID(), idFor(r.modelId), r.taskKey, r.cases, r.passed, r.passRate, r.costMicroUsd, r.p50LatencyMs, r.p95LatencyMs, r.baseline ? json(r.baseline) : null, r.at],
    );
  }
  async latestTestReport(modelId: string, taskKey: string) {
    const [r] = await this.sql.query<Row>("SELECT * FROM ai_test_report WHERE model_id = $1 AND task_key = $2 ORDER BY at DESC LIMIT 1", [idFor(modelId), taskKey]);
    return r ? ({ modelId, taskKey, at: iso(r.at), cases: num(r.cases), passed: num(r.passed), passRate: num(r.pass_rate), costMicroUsd: num(r.cost_micros), p50LatencyMs: num(r.p50_ms), p95LatencyMs: num(r.p95_ms), baseline: parse(r.baseline, undefined) } as TestReport) : null;
  }
  async getSettings(): Promise<GatewaySettings> {
    const [r] = await this.sql.query<Row>("SELECT * FROM ai_settings WHERE id = 'global'");
    if (!r) return structuredClone(DEFAULT_SETTINGS);
    return {
      globalKillSwitch: !!r.global_kill_switch, dailyCostCeilingMicroUsd: r.daily_cost_ceiling_micros === null || r.daily_cost_ceiling_micros === undefined ? null : num(r.daily_cost_ceiling_micros),
      debugSample: parse(r.debug_sample, DEFAULT_SETTINGS.debugSample),
    };
  }
  async saveSettings(s: GatewaySettings) {
    await this.sql.query(
      `INSERT INTO ai_settings (id, global_kill_switch, daily_cost_ceiling_micros, debug_sample, updated_at) VALUES ('global',$1,$2,$3::jsonb, now())
       ON CONFLICT (id) DO UPDATE SET global_kill_switch=$1, daily_cost_ceiling_micros=$2, debug_sample=$3::jsonb, updated_at=now()`,
      [s.globalKillSwitch, s.dailyCostCeilingMicroUsd, json(s.debugSample)],
    );
  }
  async appendDebugSample(s: DebugSample) {
    const st = await this.getSettings();
    const exp = st.debugSample.expiresAt ?? new Date(Date.parse(s.at) + 3600_000).toISOString();
    await this.sql.query(
      "INSERT INTO ai_debug_sample (id, task_key, model_id, request, response, at, expires_at) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7)",
      [crypto.randomUUID(), s.taskKey, idFor(s.modelId), json(s.request), json(s.response), s.at, exp],
    );
  }
  async listDebugSamples() {
    const rows = await this.sql.query<Row>("SELECT * FROM ai_debug_sample WHERE expires_at > now() ORDER BY at DESC LIMIT 500");
    return rows.map((r): DebugSample => ({ at: iso(r.at), taskKey: String(r.task_key), modelId: String(r.model_id ?? ""), request: parse(r.request, ""), response: parse(r.response, "") }));
  }
  async purgeExpiredDebugSamples(now: string) {
    const r = await this.sql.query<Row>("WITH d AS (DELETE FROM ai_debug_sample WHERE expires_at <= $1 RETURNING 1) SELECT count(*) AS n FROM d", [now]);
    return num(r[0]?.n);
  }
  async appendAudit(e: { at: string; actor: string; action: string; target: string; before?: unknown; after?: unknown }) {
    await this.sql.query(
      "INSERT INTO audit_log (actor_id, action, target_type, target_id, before, after, reason, created_at) VALUES ($1,$2,'ai',$3,$4::jsonb,$5::jsonb,$6,$7)",
      [isUuid(e.actor) ? e.actor : null, e.action, e.target, e.before === undefined ? null : json(e.before), e.after === undefined ? null : json(e.after), isUuid(e.actor) ? null : `actor:${e.actor}`, e.at],
    );
  }
  async listAudit() {
    const rows = await this.sql.query<Row>("SELECT * FROM audit_log WHERE target_type = 'ai' ORDER BY id");
    return rows.map((r) => ({ at: iso(r.created_at), actor: String(r.actor_id ?? String(r.reason ?? "").replace(/^actor:/, "")), action: String(r.action), target: String(r.target_id), before: parse(r.before, undefined), after: parse(r.after, undefined) }));
  }
}
