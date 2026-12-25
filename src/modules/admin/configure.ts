/**
 * Composition entry point (WS-R calls `configureAdmin(deps)` with ModuleDeps, in dependency order).
 * Structural deps so this module imports nothing from src/server:
 *   db    Prisma client (schema `uniplanr`) or null in memory mode  -> persistent audit log + DB-backed resource facts
 *   apis  resolved module APIs                                       -> ports (accounts, billing admin, ai admin, documents advisor, chat)
 * Without `db` everything stays in memory (demo data) and `configureAdmin` returns what it did not wire.
 */
import type { Role } from "@/contracts";
import { createAuditWriter } from "./audit";
import { createAiConfigRepo, createProviderConfigRepo, createSecretBox } from "./config-repos";
import type { ResourceFacts } from "./can";
import { pickPort, type AccountsPort, type AiAdminPort, type BillingAdminPort, type ChatReadPort, type DocumentsAdvisorPort, type ExternalPorts } from "./ports";
import { getAdminRuntime } from "./runtime";
import { createSqlBillingOverrides } from "./services/billing-sql";
import { createSqlCommsOverrides } from "./services/comms-sql";
import { PrismaRuleRepo, PrismaSettingsRepo, PrismaTemplateRepo, notificationsState } from "@/modules/notifications";
import { createSqlSystemOverrides } from "./services/system-sql";
import { configureSystemSettings } from "../_shared/system-settings";
import { createSqlAdvisorOverrides } from "./services/advisors-sql";
import { createSqlDashboardOverrides } from "./services/dashboard-sql";
import { createSqlCatalogLists } from "./services/catalog-lists-sql";
import { createAdvisorReveal } from "@/modules/billing";
import { createRealBillingOverrides } from "./services/billing-real";
import { createSqlUserOverrides } from "./services/users-sql";
import { createSqlAuditStore, type SqlTx } from "./sql-audit";
import type { AdminSession } from "./guard";

export interface AdminDeps { db: unknown | null; apis: object; now?: () => Date; /** base64 32-byte key for provider credentials; defaults to CRYPTO_MASTER_KEY. Without it keys cannot be stored. */ secretKey?: string }
export interface ConfigureResult { audit: "sql" | "memory"; facts: "sql" | "memory"; session: "accounts" | "dev"; ports: string[]; missing: string[]; settings: "sql" | "memory"; credentials: "encrypted" | "unavailable" }

const isSql = (db: unknown): db is SqlTx => !!db && typeof (db as SqlTx).$queryRawUnsafe === "function" && typeof (db as SqlTx).$transaction === "function";

function sqlFacts(db: SqlTx): ResourceFacts {
  return {
    async isAssigned(advisorId, studentId) {
      const r = await db.$queryRawUnsafe<unknown[]>("SELECT 1 FROM advisor_assignment WHERE advisor_id = $1::uuid AND student_id = $2::uuid AND status = 'active' AND ended_at IS NULL LIMIT 1", advisorId, studentId);
      return r.length > 0;
    },
    async rolesOf(userId) {
      const r = await db.$queryRawUnsafe<{ key: string }[]>("SELECT r.key FROM user_role ur JOIN role r ON r.id = ur.role_id WHERE ur.user_id = $1::uuid", userId);
      return r.map((x) => x.key as Role);
    },
  };
}

export async function configureAdmin(deps: AdminDeps): Promise<ConfigureResult> {
  const rt = getAdminRuntime();
  const apis = deps.apis as Record<string, unknown>;
  const out: ConfigureResult = { audit: "memory", facts: "memory", session: "dev", ports: [], missing: [], settings: "memory", credentials: "unavailable" };

  if (isSql(deps.db)) {
    rt.use({ audit: createAuditWriter(createSqlAuditStore(deps.db), () => (deps.now?.() ?? new Date()).toISOString()) });
    // facts are read by guardDeps.facts (same object): replace its methods in place
    Object.assign(rt.facts, sqlFacts(deps.db));
    out.audit = "sql"; out.facts = "sql";
    // The Users console reads and writes the real tables (uuid ids), not the demo fixtures.
    Object.assign(rt.users, createSqlUserOverrides(deps.db, () => rt.ext));
    Object.assign(rt.billing, createSqlBillingOverrides(deps.db));
    Object.assign(rt.dashboard, createSqlDashboardOverrides(deps.db));
    Object.assign(rt.system, createSqlSystemOverrides(deps.db));
    Object.assign(rt.catalogLists, createSqlCatalogLists(deps.db)); // list pages filter, count and page in SQL
    configureSystemSettings(deps.db);
    Object.assign(rt.comms, createSqlCommsOverrides(deps.db, { templates: new PrismaTemplateRepo(deps.db as never), rules: new PrismaRuleRepo(deps.db as never), settings: new PrismaSettingsRepo(deps.db as never) },
      () => { try { return notificationsState().providers.email as never; } catch { return undefined; } }));
    Object.assign(rt.advisors, createSqlAdvisorOverrides(deps.db, () => rt.users as never, () => rt.ext));
    const box = createSecretBox(deps.secretKey ?? process.env.CRYPTO_MASTER_KEY);
    const repos = { ai: createAiConfigRepo(deps.db), providers: createProviderConfigRepo(deps.db, box) };
    rt.use({ ext: { repos } });
    out.settings = "sql"; out.credentials = box ? "encrypted" : "unavailable";
    if (!box) out.missing.push("CRYPTO_MASTER_KEY (provider keys cannot be saved)");
    // Load persisted provider settings into the service state so validation sees what is really configured.
    const saved = await repos.providers.list().catch(() => []);
    for (const p of rt.state.providers) {
      const r = saved.filter((x) => x.provider === p.key).sort((a, b) => Number(b.enabled) - Number(a.enabled))[0];
      p.keys = p.keys.map((k) => ({ name: k.name, set: false })); p.enabled = false; p.mode = "test"; p.lastTestAt = undefined; p.lastTestOk = undefined;
      if (r) { p.enabled = r.enabled; p.mode = r.mode; p.priority = r.priority; p.lastTestAt = r.lastTestAt; p.lastTestOk = r.lastTestOk; p.keys = p.keys.map((k) => { const f = r.keys.find((x) => x.name === k.name); return { name: k.name, set: !!f?.set, last4: f?.last4 }; }); }
    }
  } else out.missing.push("db (audit log and assignments stay in memory)");

  const accounts = apis.accounts as (AccountsPort & { getSession?: () => Promise<AdminSession | null> }) | undefined;
  const ext: ExternalPorts = {};
  if (accounts?.getSession) {
    rt.use({
      getSession: async () => {
        const s = await accounts.getSession!();
        if (!s) return null;
        const subject = await accounts.getAccessSubject?.().catch(() => null);
        return { ...s, authenticatedAt: subject?.authenticatedAt } as AdminSession;
      },
    });
    out.session = "accounts"; ext.accounts = accounts;
  } else out.missing.push("accounts.getSession");

  const billing = pickPort<BillingAdminPort>(apis.billing, "providerStatus");
  if (billing) {
    // Provider keys and settings stay on the admin config repo (same table, same format): hand the services only plans, orders, refunds and the probe,
    // so a key is never written twice with two different master keys.
    const b = billing as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>;
    const bound = Object.fromEntries(["listPlans", "catalog", "setPlanPrices", "updatePlan", "listOrders", "refund", "testConnection", "grantDocumentSlots", "grantPlanTime"]
      .filter((k) => typeof b[k] === "function").map((k) => [k, b[k]!.bind(billing)])) as BillingAdminPort;
    ext.billing = bound;
    if (isSql(deps.db) && bound.catalog && bound.updatePlan && bound.setPlanPrices && bound.listOrders && bound.refund) {
      const real = createRealBillingOverrides(bound as never, deps.db, rt.state);
      Object.assign(rt.billing, real, { isReal: true });
      await real.loadRouting().catch(() => undefined);
    }
  } else out.missing.push("billing admin (expose `admin` with providerStatus/listPlans/...)");
  const ai = pickPort<AiAdminPort>(apis.ai, "listModels"); if (ai) ext.ai = ai; else out.missing.push("ai admin (expose `admin` = createAiAdmin(...))");
  const documents = pickPort<DocumentsAdvisorPort>(apis.documents, "advisorList"); if (documents) ext.documents = documents; else out.missing.push("documents advisor API");
  const chat = pickPort<ChatReadPort>(apis.chat, "getTranscript"); if (chat) ext.chat = chat; else out.missing.push("chat transcript reader");
  if (isSql(deps.db)) ext.portalVault = createAdvisorReveal(); // the real vault: only the assigned advisor, with 2FA and a reason
  rt.use({ ext });
  out.ports = Object.keys(ext);
  return out;
}
