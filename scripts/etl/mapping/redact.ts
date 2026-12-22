/**
 * Credential safety for the ETL. Legacy portal logins, API keys, tokens and debug data are NEVER migrated,
 * and never appear in quarantine payloads, reports or logs. The only exception is a portal login of an
 * in-flight case, which goes through `buildPortalAccessInput` into the encrypted vault (WS-L crypto).
 */

/** Column names (any table) whose values must never be copied. Matched case-insensitively. */
export const FORBIDDEN_COLUMNS = [
  "application_login", "application_password", "applicationlogin", "applicationpassword",
  "external_account", "externalaccount", "portal_username", "portal_password",
  "password", "remember_token", "two_factor_secret", "two_factor_recovery_codes",
  "api_key", "apikey", "secret", "token", "access_token", "refresh_token", "stripe_id", "pm_type", "pm_last_four",
  "credits", "credits_updated_at", "credit_plan", "total_credits_purchased", "total_credits_used", "cost_of_credit_used",
] as const;

const FORBIDDEN = new Set<string>(FORBIDDEN_COLUMNS);
const looksSecret = (key: string) => /(password|secret|api[_-]?key|token|credential)/i.test(key);

/** Deep copy with forbidden/secret-looking keys replaced by "[redacted]". Use for every quarantine payload. */
export function redactLegacyRow<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => redactLegacyRow(v)) as unknown as T;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = FORBIDDEN.has(k.toLowerCase()) || looksSecret(k) ? "[redacted]" : redactLegacyRow(v);
    }
    return out as T;
  }
  return value;
}

export interface PortalAccessInput {
  legacyApplicationId: string;
  /** plaintext only until the injected encrypt() runs; never logged */
  plaintext: string;
  /** the student must be notified when an import happens */
  notifyStudent: true;
}

/** Returns null for anything that is not an in-flight case or has no stored login. */
export function buildPortalAccessInput(args: {
  inFlight: boolean;
  legacyApplicationId: string;
  login: string | null | undefined;
  password: string | null | undefined;
}): PortalAccessInput | null {
  if (!args.inFlight || !args.login || !args.password) return null;
  return {
    legacyApplicationId: args.legacyApplicationId,
    plaintext: JSON.stringify({ login: args.login, password: args.password }),
    notifyStudent: true,
  };
}
