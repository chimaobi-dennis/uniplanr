/**
 * Feature flags and site settings, persisted in the `setting` table by the admin console and read by whoever acts on them
 * (the request proxy for maintenance mode, notifications for SMS). Not a module: no business logic, just a cached reader.
 * Without a database it answers with the defaults, so nothing depends on the console having been configured.
 */
import { globalSingleton } from "./singleton";

export interface FlagDef { key: string; description: string; defaultEnabled: boolean }
/** Only flags that code actually reads belong here: a switch nothing listens to would be a lie. */
export const FLAG_DEFS: readonly FlagDef[] = [
  { key: "sms.reminders", description: "Send SMS reminders (Pro and Premium). Off stops every SMS; email and in-app continue.", defaultEnabled: true },
];
export interface FlagState { enabled: boolean; rolloutPct: number; updatedAt?: string; updatedBy?: string }
export interface SiteSettings { siteName: string; maintenanceMode: boolean; supportEmail: string; supportWhatsApp: string; supportHours: string; emailVerificationRequired: boolean; auditRetentionDays: number; softDeleteRetentionDays: number; chatRetentionDays: number; ipAllowList: string[] }
export const SITE_DEFAULTS: SiteSettings = { siteName: "Uniplanr", maintenanceMode: false, supportEmail: "", supportWhatsApp: "", supportHours: "", emailVerificationRequired: true, auditRetentionDays: 730, softDeleteRetentionDays: 30, chatRetentionDays: 365, ipAllowList: [] };
export const FLAGS_KEY = "system.flags";
export const SITE_KEY = "system.site";

interface Reader { $queryRawUnsafe<T = unknown>(sql: string, ...v: unknown[]): Promise<T> }
const TTL_MS = 10_000;
const state = () => globalSingleton("system-settings", () => ({ db: null as Reader | null, at: 0, flags: {} as Record<string, FlagState>, site: { ...SITE_DEFAULTS } as SiteSettings, inflight: null as Promise<void> | null }));

export function configureSystemSettings(db: Reader | null): void { const s = state(); s.db = db; s.at = 0; }
export function invalidateSystemSettings(): void { state().at = 0; }

async function refresh(): Promise<void> {
  const s = state();
  if (!s.db) return;
  if (Date.now() - s.at < TTL_MS) return;
  s.inflight ??= (async () => {
    try {
      const rows = await s.db!.$queryRawUnsafe<{ key: string; value: unknown }[]>("SELECT key, value FROM setting WHERE key IN ($1, $2)", FLAGS_KEY, SITE_KEY);
      for (const r of rows) {
        if (r.key === FLAGS_KEY && r.value && typeof r.value === "object") s.flags = r.value as Record<string, FlagState>;
        if (r.key === SITE_KEY && r.value && typeof r.value === "object") s.site = { ...SITE_DEFAULTS, ...(r.value as Partial<SiteSettings>) };
      }
      s.at = Date.now();
    } catch { /* keep the last known values; a settings read must never take a page down */ s.at = Date.now() - TTL_MS + 2_000; }
    finally { s.inflight = null; }
  })();
  await s.inflight;
}

const bucket = (key: string, subject: string) => { let h = 2166136261; for (const c of `${key}:${subject}`) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % 100; };

/** `subject` makes a partial rollout stable per user. Unknown flags are off. */
export async function isFeatureEnabled(key: string, subject?: string): Promise<boolean> {
  const def = FLAG_DEFS.find((f) => f.key === key);
  if (!def) return false;
  await refresh();
  const f = state().flags[key];
  const on = f ? f.enabled : def.defaultEnabled;
  if (!on) return false;
  const pct = f?.rolloutPct ?? 100;
  return pct >= 100 || (!!subject && bucket(key, subject) < pct);
}
export async function getSiteSettings(): Promise<SiteSettings> { await refresh(); return state().site; }
export async function isMaintenanceMode(): Promise<boolean> { return (await getSiteSettings()).maintenanceMode; }
