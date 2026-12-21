import { decrypt, encrypt, parseEnvelope, rewrap, serializeEnvelope, type Keyring } from "../../../lib/crypto";
import type { PaymentProviderKey, ProviderCredentials, ProviderMode } from "./types";

/**
 * Provider credentials: write-only from the UI (set / rotate, never read back),
 * encrypted at rest with envelope encryption, env vars take precedence.
 * Routing settings (enabled, priority, countries, currencies) are NOT secret
 * and live beside the ciphertext.
 */
export interface ProviderSettings {
  provider: PaymentProviderKey;
  mode: ProviderMode;
  enabled: boolean;
  /** Lower number = offered first. */
  priority: number;
  /** Overrides adapter capabilities when set. Empty = use the adapter's. */
  countries: string[];
  currencies: string[];
}

export interface StoredCredentials {
  provider: PaymentProviderKey;
  mode: ProviderMode;
  ciphertext: string;
  /** Masked hint (last 4) for the UI. Never the value. */
  hint: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface ProviderConfigStore {
  getSettings(provider: PaymentProviderKey): Promise<ProviderSettings | null>;
  putSettings(s: ProviderSettings): Promise<void>;
  listSettings(): Promise<ProviderSettings[]>;
  getCredentials(provider: PaymentProviderKey, mode: ProviderMode): Promise<StoredCredentials | null>;
  putCredentials(c: StoredCredentials): Promise<void>;
  listCredentials(): Promise<StoredCredentials[]>;
}

export class InMemoryProviderConfigStore implements ProviderConfigStore {
  private settings = new Map<string, ProviderSettings>();
  private creds = new Map<string, StoredCredentials>();
  async getSettings(p: PaymentProviderKey) { return this.settings.get(p) ?? null; }
  async putSettings(s: ProviderSettings) { this.settings.set(s.provider, s); }
  async listSettings() { return [...this.settings.values()]; }
  async getCredentials(p: PaymentProviderKey, m: ProviderMode) { return this.creds.get(`${p}/${m}`) ?? null; }
  async putCredentials(c: StoredCredentials) { this.creds.set(`${c.provider}/${c.mode}`, c); }
  async listCredentials() { return [...this.creds.values()]; }
}

export type CredentialInput = Omit<ProviderCredentials, "mode">;
const ctx = (p: PaymentProviderKey, m: ProviderMode) => `provider_config:${p}:${m}`;

const ENV_PREFIX: Record<PaymentProviderKey, string> = {
  stripe: "STRIPE", paystack: "PAYSTACK", flutterwave: "FLUTTERWAVE", remita: "REMITA",
};

/** Credentials from env, e.g. STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_MODE. Env wins over the store. */
export function credentialsFromEnv(provider: PaymentProviderKey, env: Record<string, string | undefined> = process.env): ProviderCredentials | null {
  const p = ENV_PREFIX[provider];
  const secretKey = env[`${p}_SECRET_KEY`];
  if (!secretKey) return null;
  const guess: ProviderMode = /(_live_|live_)/.test(secretKey) || env[`${p}_MODE`] === "live" ? "live" : "test";
  return {
    mode: (env[`${p}_MODE`] as ProviderMode | undefined) ?? guess,
    secretKey,
    webhookSecret: env[`${p}_WEBHOOK_SECRET`],
    publicKey: env[`${p}_PUBLIC_KEY`],
  };
}

export interface ConfigAudit {
  action: "credentials_set" | "credentials_rotated" | "settings_changed" | "test_connection";
  actorId: string;
  provider: PaymentProviderKey;
  mode?: ProviderMode;
  at: Date;
}

export class ProviderConfigService {
  constructor(
    private d: {
      store: ProviderConfigStore;
      keyring: Keyring;
      audit: (e: ConfigAudit) => void | Promise<void>;
      env?: Record<string, string | undefined>;
      now?: () => Date;
    },
  ) {}
  private now = () => (this.d.now ?? (() => new Date()))();

  /** WRITE-ONLY: set or rotate credentials. Caller must already have passed RBAC (billing permission + 2FA). */
  async setCredentials(actorId: string, provider: PaymentProviderKey, mode: ProviderMode, input: CredentialInput): Promise<void> {
    if (!input.secretKey) throw new Error("secretKey required");
    const existing = await this.d.store.getCredentials(provider, mode);
    const payload = JSON.stringify({ secretKey: input.secretKey, webhookSecret: input.webhookSecret, publicKey: input.publicKey, extra: input.extra });
    await this.d.store.putCredentials({
      provider, mode,
      ciphertext: serializeEnvelope(encrypt(payload, ctx(provider, mode), this.d.keyring)),
      hint: `…${input.secretKey.slice(-4)}`,
      updatedAt: this.now(), updatedBy: actorId,
    });
    await this.d.audit({ action: existing ? "credentials_rotated" : "credentials_set", actorId, provider, mode, at: this.now() });
  }

  async updateSettings(actorId: string, s: ProviderSettings): Promise<void> {
    await this.d.store.putSettings(s);
    await this.d.audit({ action: "settings_changed", actorId, provider: s.provider, mode: s.mode, at: this.now() });
  }

  /** Server-only. Env vars take precedence over stored credentials. Never expose to the client. */
  async getProviderConfig(provider: PaymentProviderKey, mode?: ProviderMode): Promise<ProviderCredentials | null> {
    const fromEnv = credentialsFromEnv(provider, this.d.env);
    if (fromEnv) return fromEnv;
    const settings = await this.d.store.getSettings(provider);
    const m = mode ?? settings?.mode ?? "test";
    const row = await this.d.store.getCredentials(provider, m);
    if (!row) return null;
    const p = JSON.parse(decrypt(parseEnvelope(row.ciphertext), ctx(provider, m), this.d.keyring));
    return { mode: m, ...p };
  }

  /** What the admin UI may see: no secrets, only presence, mode and a masked hint. */
  async publicStatus() {
    const all = await this.d.store.listSettings();
    const out = [];
    for (const s of all) {
      const row = await this.d.store.getCredentials(s.provider, s.mode);
      const env = credentialsFromEnv(s.provider, this.d.env);
      out.push({
        ...s,
        credentialsSource: env ? ("env" as const) : row ? ("store" as const) : ("missing" as const),
        hint: env ? "set via environment" : row?.hint ?? null,
        updatedAt: row?.updatedAt ?? null,
      });
    }
    return out;
  }

  /** Master-key rotation: re-wrap every stored credential. */
  async rotateMasterKey(): Promise<number> {
    let n = 0;
    for (const c of await this.d.store.listCredentials()) {
      const env = parseEnvelope(c.ciphertext);
      const next = rewrap(env, ctx(c.provider, c.mode), this.d.keyring);
      if (next !== env) {
        await this.d.store.putCredentials({ ...c, ciphertext: serializeEnvelope(next) });
        n++;
      }
    }
    return n;
  }
}
