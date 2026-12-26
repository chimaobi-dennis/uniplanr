/**
 * Persistent repos for the settings the admin console edits: AI providers/models/task routes (+ global AI settings) and payment
 * provider settings with write-only, encrypted credentials. Raw SQL over the schema-v2 tables (schema `uniplanr`), through the
 * same structural `SqlTx` as the audit store, so nothing here imports the generated Prisma client. Tested on PGlite only.
 *
 * Secrets: credentials are one JSON object {fieldName: value}, sealed with AES-256-GCM (layout: iv[12] | tag[16] | ciphertext) under
 * a 32-byte master key (CRYPTO_MASTER_KEY, base64). Values are never returned; only `set` and `last4` leave this file.
 * Without a master key the repos refuse to store credentials (fail closed) and everything else still works.
 */
import { AppError } from "@/contracts";
import { decrypt, encrypt, parseEnvelope, serializeEnvelope, type Keyring } from "@/lib/crypto";
import type { Sql, SqlTx } from "./sql-audit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v?: string | null) => (v && UUID.test(v) ? v : null);

// ───────── envelope box ─────────
/**
 * The same envelope the billing module reads (src/lib/crypto: AES-256-GCM, JSON envelope stored as UTF-8 bytes, context-bound), under
 * the one app master key CRYPTO_MASTER_KEY. Admin writes and billing reads the same bytes: one format, one key.
 */
export interface SecretBox { keyId: string; seal(json: Record<string, unknown>, context?: string): Buffer; open(blob: Uint8Array, context?: string): Record<string, unknown> }
export function createSecretBox(masterKeyBase64: string | undefined, keyId = "master-1"): SecretBox | undefined {
  if (!masterKeyBase64) return undefined;
  const key = Buffer.from(masterKeyBase64, "base64");
  if (key.length !== 32) throw new AppError("internal", "Master key must be 32 bytes (base64)");
  const ring: Keyring = { currentKeyId: keyId, keys: { [keyId]: key } };
  return {
    keyId,
    seal: (json, context = "") => Buffer.from(serializeEnvelope(encrypt(JSON.stringify(json), context, ring)), "utf8"),
    open: (blob, context = "") => JSON.parse(decrypt(parseEnvelope(Buffer.from(blob).toString("utf8")), context, ring)) as Record<string, unknown>,
  };
}

// ───────── AI config ─────────
export interface AiProviderRec { id: string; key: string; name: string; enabled: boolean; keySource: "env" | "stored" | "missing"; lastTestAt?: string; lastTestOk?: boolean }
export interface AiModelRec { id: string; providerKey: string; providerModelId: string; displayName: string; enabled: boolean; inMicro: number; outMicro: number; tools: boolean; structuredOutput: boolean; vision: boolean }
export interface AiRouteVersionRec { id: string; task: string; version: number; status: "draft" | "testing" | "active" | "superseded"; primaryModelId: string; fallbackModelIds: string[]; planOverrides: Record<string, string>; canaryPercent: number; active: boolean; createdBy?: string; createdAt: string }
export interface AiSettingsRec { globalKillSwitch: boolean; dailyCostCeilingMicros: number | null }

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? new Date(String(v)).toISOString() : "");
const n = (v: unknown) => Number(v ?? 0);

export function createAiConfigRepo(db: SqlTx) {
  const q = <T>(sql: string, ...v: unknown[]) => db.$queryRawUnsafe<T[]>(sql, ...v);
  const routeVersionRow = (r: Record<string, unknown>): AiRouteVersionRec => ({
    id: String(r.id), task: String(r.task_key), version: n(r.version), status: r.status as AiRouteVersionRec["status"], primaryModelId: String(r.primary_model_id),
    fallbackModelIds: (r.fallback_model_ids as string[] | null) ?? [], planOverrides: (r.plan_overrides as Record<string, string> | null) ?? {}, canaryPercent: n(r.canary_percent),
    active: r.active_version_id === r.id, createdBy: r.created_by ? String(r.created_by) : undefined, createdAt: iso(r.created_at),
  });
  return {
    async providers(): Promise<AiProviderRec[]> {
      const rows = await q<Record<string, unknown>>("SELECT id, key, name, enabled, credential_env_var, (credential_ciphertext IS NOT NULL) AS stored, last_tested_at, last_test_ok FROM ai_provider ORDER BY key");
      return rows.map((r) => ({ id: String(r.id), key: String(r.key), name: String(r.name), enabled: !!r.enabled, keySource: r.credential_env_var ? "env" : r.stored ? "stored" : "missing", lastTestAt: r.last_tested_at ? iso(r.last_tested_at) : undefined, lastTestOk: r.last_test_ok == null ? undefined : !!r.last_test_ok }));
    },
    async upsertProvider(i: { key: string; name: string; credentialEnvVar?: string }) {
      await db.$executeRawUnsafe(`INSERT INTO ai_provider (id, key, name, credential_env_var, updated_at) VALUES (gen_random_uuid(), $1, $2, $3, now())
        ON CONFLICT (key) DO UPDATE SET name = EXCLUDED.name, credential_env_var = COALESCE(EXCLUDED.credential_env_var, ai_provider.credential_env_var), updated_at = now()`, i.key, i.name, i.credentialEnvVar ?? null);
    },
    async recordProviderTest(id: string, ok: boolean) { await db.$executeRawUnsafe("UPDATE ai_provider SET last_tested_at = now(), last_test_ok = $2, updated_at = now() WHERE id = $1::uuid", id, ok); },
    async models(): Promise<AiModelRec[]> {
      const rows = await q<Record<string, unknown>>("SELECT m.id, p.key AS provider_key, m.model_id, m.display_name, m.status::text AS status, m.input_price_micros, m.output_price_micros, m.capabilities FROM ai_model m JOIN ai_provider p ON p.id = m.provider_id ORDER BY p.key, m.display_name");
      return rows.map((r) => { const c = (r.capabilities as Record<string, unknown> | null) ?? {}; return { id: String(r.id), providerKey: String(r.provider_key), providerModelId: String(r.model_id), displayName: String(r.display_name), enabled: r.status === "enabled", inMicro: n(r.input_price_micros), outMicro: n(r.output_price_micros), tools: !!c.tools, structuredOutput: !!c.structuredOutput, vision: !!c.vision }; });
    },
    async addModel(i: { providerKey: string; providerModelId: string; displayName: string; inMicro: number; outMicro: number; tools?: boolean; structuredOutput?: boolean; vision?: boolean }) {
      const p = await q<{ id: string }>("SELECT id::text AS id FROM ai_provider WHERE key = $1 OR id::text = $1 ORDER BY (key = $1) DESC LIMIT 1", i.providerKey); // the select sends the key; an id works too (compared as text, never cast)
      if (!p[0]) throw new AppError("not_found", "Unknown provider");
      const rows = await q<{ id: string }>(`INSERT INTO ai_model (id, provider_id, model_id, display_name, status, input_price_micros, output_price_micros, capabilities, updated_at)
        VALUES (gen_random_uuid(), $1::uuid, $2, $3, 'disabled', $4, $5, $6::jsonb, now()) ON CONFLICT (provider_id, model_id) DO UPDATE SET display_name = EXCLUDED.display_name, input_price_micros = EXCLUDED.input_price_micros, output_price_micros = EXCLUDED.output_price_micros, capabilities = EXCLUDED.capabilities, updated_at = now() RETURNING id`,
        p[0].id, i.providerModelId, i.displayName, i.inMicro, i.outMicro, JSON.stringify({ tools: !!i.tools, structuredOutput: !!i.structuredOutput, vision: !!i.vision }));
      // Registering an OpenRouter model is the owner approving its vendor: the gateway only routes to vendors on this list.
      const vendor = i.providerModelId.includes("/") ? i.providerModelId.split("/")[0]! : "";
      if (vendor) await db.$executeRawUnsafe("UPDATE ai_provider SET vendor_allow_list = array_append(COALESCE(vendor_allow_list, '{}'), $2), updated_at = now() WHERE id = $1::uuid AND key = 'openrouter' AND NOT ($2 = ANY(COALESCE(vendor_allow_list, '{}')))", p[0].id, vendor);
      return rows[0]!.id;
    },
    async setModelEnabled(id: string, enabled: boolean) {
      const c = await db.$executeRawUnsafe("UPDATE ai_model SET status = $2::ai_model_status, updated_at = now() WHERE id = $1::uuid", id, enabled ? "enabled" : "disabled");
      if (!c) throw new AppError("not_found", "Model not found");
    },
    /** Pass rate (0..1) of the newest golden run for this model on this task, or null if it was never tested. */
    async latestPassRate(modelId: string, task: string): Promise<number | null> {
      const r = (await q<{ pass_rate: unknown }>("SELECT pass_rate FROM ai_test_report WHERE model_id = $1::uuid AND task_key = $2 ORDER BY at DESC LIMIT 1", modelId, task))[0];
      return r ? Number(r.pass_rate) : null;
    },
    async routeVersions(task?: string): Promise<AiRouteVersionRec[]> {
      const rows = await q<Record<string, unknown>>(`SELECT v.id, r.task_key, v.version, v.status::text AS status, v.primary_model_id, v.fallback_model_ids, v.plan_overrides, v.canary_percent, r.active_version_id, v.created_by, v.created_at
        FROM ai_route_version v JOIN ai_route r ON r.id = v.route_id ${task ? "WHERE r.task_key = $1" : ""} ORDER BY r.task_key, v.version DESC`, ...(task ? [task] : []));
      return rows.map(routeVersionRow);
    },
    async draftRoute(actor: string, i: { task: string; primaryModelId: string; fallbackModelIds: string[]; canaryPercent?: number; note?: string }) {
      return db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("INSERT INTO ai_route (id, task_key, updated_at) VALUES (gen_random_uuid(), $1, now()) ON CONFLICT (task_key) DO NOTHING", i.task);
        const r = (await tx.$queryRawUnsafe<{ id: string; v: number }[]>("SELECT r.id, COALESCE(MAX(v.version), 0) AS v FROM ai_route r LEFT JOIN ai_route_version v ON v.route_id = r.id WHERE r.task_key = $1 GROUP BY r.id", i.task))[0]!;
        const version = n(r.v) + 1;
        await tx.$executeRawUnsafe(`INSERT INTO ai_route_version (id, route_id, version, status, primary_model_id, fallback_model_ids, canary_percent, note, created_by)
          VALUES (gen_random_uuid(), $1::uuid, $2, 'draft', $3::uuid, $4::uuid[], $5, $6, $7::uuid)`, r.id, version, i.primaryModelId, i.fallbackModelIds, i.canaryPercent ?? 0, i.note ?? null, uuidOrNull(actor));
        return version;
      });
    },
    /** Activate a version atomically: the previous active one becomes `superseded`. */
    async promote(task: string, version: number) {
      await db.$transaction(async (tx) => {
        const r = (await tx.$queryRawUnsafe<{ rid: string; vid: string }[]>("SELECT r.id AS rid, v.id AS vid FROM ai_route r JOIN ai_route_version v ON v.route_id = r.id WHERE r.task_key = $1 AND v.version = $2", task, version))[0];
        if (!r) throw new AppError("not_found", "Route version not found");
        await tx.$executeRawUnsafe("UPDATE ai_route_version SET status = 'superseded' WHERE route_id = $1::uuid AND status = 'active' AND id <> $2::uuid", r.rid, r.vid);
        await tx.$executeRawUnsafe("UPDATE ai_route_version SET status = 'active', activated_at = now() WHERE id = $1::uuid", r.vid);
        await tx.$executeRawUnsafe("UPDATE ai_route SET active_version_id = $2::uuid, updated_at = now() WHERE id = $1::uuid", r.rid, r.vid);
      });
    },
    /** Re-activate the newest older version. Returns the version rolled back to. */
    async rollback(task: string): Promise<number> {
      const vs = await this.routeVersions(task); const cur = vs.find((v) => v.active);
      const prev = vs.filter((v) => v.version < (cur?.version ?? 0) && v.status !== "draft").sort((a, b) => b.version - a.version)[0];
      if (!prev) throw new AppError("conflict", "There is no earlier version to roll back to");
      await this.promote(task, prev.version);
      return prev.version;
    },
    async settings(): Promise<AiSettingsRec> {
      const r = (await q<Record<string, unknown>>("SELECT global_kill_switch, daily_cost_ceiling_micros FROM ai_settings WHERE id = 'global'"))[0];
      return { globalKillSwitch: !!r?.global_kill_switch, dailyCostCeilingMicros: r?.daily_cost_ceiling_micros == null ? null : n(r.daily_cost_ceiling_micros) };
    },
    async setGlobalKillSwitch(on: boolean, actor: string) {
      await db.$executeRawUnsafe(`INSERT INTO ai_settings (id, global_kill_switch, updated_by, updated_at) VALUES ('global', $1, $2::uuid, now())
        ON CONFLICT (id) DO UPDATE SET global_kill_switch = EXCLUDED.global_kill_switch, updated_by = EXCLUDED.updated_by, updated_at = now()`, on, uuidOrNull(actor));
    },
    async spend(group: "task" | "model" | "plan") {
      const col = group === "task" ? "u.task_key" : group === "model" ? "COALESCE(m.display_name, 'unknown')" : "COALESCE(u.plan_key, 'none')";
      const rows = await q<Record<string, unknown>>(`SELECT ${col} AS key, COUNT(*) AS calls, COALESCE(SUM(u.cost_micros), 0) AS cost FROM ai_usage u LEFT JOIN ai_model m ON m.id = u.model_id WHERE u.created_at >= now() - interval '30 days' GROUP BY 1 ORDER BY cost DESC`);
      return rows.map((r) => ({ key: String(r.key), calls: n(r.calls), costMicroUsd: n(r.cost) }));
    },
    async health() {
      const rows = await q<Record<string, unknown>>(`SELECT m.id, COUNT(*) AS calls, COUNT(*) FILTER (WHERE u.status = 'error') AS errors, COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY u.latency_ms), 0) AS p95
        FROM ai_usage u JOIN ai_model m ON m.id = u.model_id WHERE u.created_at >= now() - interval '24 hours' GROUP BY m.id`);
      return rows.map((r) => ({ modelId: String(r.id), calls: n(r.calls), errorRatePct: n(r.calls) ? Math.round((n(r.errors) / n(r.calls)) * 1000) / 10 : 0, p95Ms: Math.round(n(r.p95)) }));
    },
  };
}
export type AiConfigRepo = ReturnType<typeof createAiConfigRepo>;

// ───────── payment provider settings ─────────
export interface ProviderConfigRec {
  provider: string; mode: "test" | "live"; enabled: boolean; priority: number; countries: string[]; currencies: string[]; methods: string[];
  keys: { name: string; set: boolean; last4?: string }[]; credentialsUpdatedAt?: string; lastTestAt?: string; lastTestOk?: boolean;
}

const ctxOf = (provider: string, mode: string) => `provider_config:${provider}:${mode}`;
/** Admin edits flat named fields; billing reads {secretKey, webhookSecret, publicKey, extra}. Remita's `apiKey` is billing's secretKey. */
const toBilling = (flat: Record<string, string>, provider: string): Record<string, unknown> => {
  const out: Record<string, unknown> = {}; const extra: Record<string, string> = {};
  for (const [k0, v] of Object.entries(flat)) {
    const k = provider === "remita" && k0 === "apiKey" ? "secretKey" : k0;
    if (k === "secretKey" || k === "webhookSecret" || k === "publicKey") out[k] = v; else extra[k] = v;
  }
  if (Object.keys(extra).length) out.extra = extra;
  return out;
};
const toFlat = (payload: Record<string, unknown>, provider: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (k === "extra" && v && typeof v === "object") Object.assign(out, v as Record<string, string>);
    else if (typeof v === "string") out[provider === "remita" && k === "secretKey" ? "apiKey" : k] = v;
  }
  return out;
};

export function createProviderConfigRepo(db: SqlTx, box?: SecretBox) {
  const q = <T>(sql: string, ...v: unknown[]) => db.$queryRawUnsafe<T[]>(sql, ...v);
  const blobOf = async (tx: Sql, provider: string, mode: string) => {
    const r = (await tx.$queryRawUnsafe<{ credentials_ciphertext: Uint8Array | null }[]>("SELECT credentials_ciphertext FROM payment_provider_config WHERE provider = $1::payment_provider_key AND mode = $2::provider_mode", provider, mode))[0];
    return r?.credentials_ciphertext && box ? toFlat(box.open(r.credentials_ciphertext, ctxOf(provider, mode)), provider) : {};
  };
  return {
    /** Masked view only: field names, whether set, and the last 4 characters. */
    async list(): Promise<ProviderConfigRec[]> {
      const rows = await q<Record<string, unknown>>("SELECT provider::text AS provider, mode::text AS mode, enabled, priority, countries, currencies, methods, credentials_ciphertext, credentials_updated_at, last_tested_at, last_test_ok FROM payment_provider_config ORDER BY priority, provider, mode");
      return rows.map((r) => {
        let creds: Record<string, string> = {};
        if (r.credentials_ciphertext && box) { try { creds = toFlat(box.open(r.credentials_ciphertext as Uint8Array, ctxOf(String(r.provider), String(r.mode))), String(r.provider)); } catch { creds = {}; } }
        return { provider: String(r.provider), mode: r.mode as "test" | "live", enabled: !!r.enabled, priority: n(r.priority), countries: (r.countries as string[]) ?? [], currencies: (r.currencies as string[]) ?? [], methods: (r.methods as string[]) ?? [],
          keys: Object.entries(creds).map(([name, v]) => ({ name, set: v.length > 0, last4: v.slice(-4) })), credentialsUpdatedAt: r.credentials_updated_at ? iso(r.credentials_updated_at) : undefined,
          lastTestAt: r.last_tested_at ? iso(r.last_tested_at) : undefined, lastTestOk: r.last_test_ok == null ? undefined : !!r.last_test_ok };
      });
    },
    async saveSettings(i: { provider: string; mode: "test" | "live"; enabled?: boolean; priority?: number; countries?: string[]; currencies?: string[]; methods?: string[] }) {
      await db.$executeRawUnsafe(`INSERT INTO payment_provider_config (id, provider, mode, enabled, priority, countries, currencies, methods, updated_at)
        VALUES (gen_random_uuid(), $1::payment_provider_key, $2::provider_mode, COALESCE($3, false), COALESCE($4, 100), COALESCE($5::text[], '{}'), COALESCE($6::text[], '{}'), COALESCE($7::text[], '{}'), now())
        ON CONFLICT (provider, mode) DO UPDATE SET enabled = COALESCE($3, payment_provider_config.enabled), priority = COALESCE($4, payment_provider_config.priority),
          countries = COALESCE($5::text[], payment_provider_config.countries), currencies = COALESCE($6::text[], payment_provider_config.currencies), methods = COALESCE($7::text[], payment_provider_config.methods), updated_at = now()`,
        i.provider, i.mode, i.enabled ?? null, i.priority ?? null, i.countries ?? null, i.currencies ?? null, i.methods ?? null);
    },
    /** Write-only: merges one field into the encrypted blob. Nothing is returned. */
    async setKey(i: { provider: string; mode: "test" | "live"; name: string; value: string; actor: string }) {
      if (!box) throw new AppError("conflict", "Credential storage is not configured (no master key)");
      await db.$transaction(async (tx) => {
        const next: Record<string, string> = { ...(await blobOf(tx, i.provider, i.mode)), [i.name]: i.value };
        await tx.$executeRawUnsafe(`INSERT INTO payment_provider_config (id, provider, mode, credentials_ciphertext, key_id, credentials_updated_at, credentials_updated_by, routing, updated_at)
          VALUES (gen_random_uuid(), $1::payment_provider_key, $2::provider_mode, $3, $4, now(), $5::uuid, jsonb_build_object('hint', $6::text), now())
          ON CONFLICT (provider, mode) DO UPDATE SET credentials_ciphertext = EXCLUDED.credentials_ciphertext, key_id = EXCLUDED.key_id, credentials_updated_at = now(), credentials_updated_by = EXCLUDED.credentials_updated_by,
            routing = COALESCE(payment_provider_config.routing, '{}'::jsonb) || jsonb_build_object('hint', $6::text), updated_at = now()`,
          i.provider, i.mode, box.seal(toBilling(next, i.provider), ctxOf(i.provider, i.mode)), box.keyId, uuidOrNull(i.actor), `…${(next.secretKey ?? next.apiKey ?? i.value).slice(-4)}`);
      });
    },
    async recordTest(provider: string, mode: "test" | "live", ok: boolean) {
      await db.$executeRawUnsafe("UPDATE payment_provider_config SET last_tested_at = now(), last_test_ok = $3, updated_at = now() WHERE provider = $1::payment_provider_key AND mode = $2::provider_mode", provider, mode, ok);
    },
  };
}
export type ProviderConfigRepo = ReturnType<typeof createProviderConfigRepo>;
