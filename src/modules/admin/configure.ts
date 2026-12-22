/**
 * Composition entry point (WS-R calls `configureAdmin(deps)` with ModuleDeps, in dependency order).
 * Structural deps so this module imports nothing from src/server:
 *   db    Prisma client (schema `uniplanr`) or null in memory mode  -> persistent audit log + DB-backed resource facts
 *   apis  resolved module APIs                                       -> ports (accounts, billing admin, ai admin, documents advisor, chat)
 * Without `db` everything stays in memory (demo data) and `configureAdmin` returns what it did not wire.
 */
import type { Role } from "@/contracts";
import { createAuditWriter } from "./audit";
import type { ResourceFacts } from "./can";
import { pickPort, type AccountsPort, type AiAdminPort, type BillingAdminPort, type ChatReadPort, type DocumentsAdvisorPort, type ExternalPorts } from "./ports";
import { getAdminRuntime } from "./runtime";
import { createSqlAuditStore, type SqlTx } from "./sql-audit";
import type { AdminSession } from "./guard";

export interface AdminDeps { db: unknown | null; apis: object; now?: () => Date }
export interface ConfigureResult { audit: "sql" | "memory"; facts: "sql" | "memory"; session: "accounts" | "dev"; ports: string[]; missing: string[] }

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

export function configureAdmin(deps: AdminDeps): ConfigureResult {
  const rt = getAdminRuntime();
  const apis = deps.apis as Record<string, unknown>;
  const out: ConfigureResult = { audit: "memory", facts: "memory", session: "dev", ports: [], missing: [] };

  if (isSql(deps.db)) {
    rt.use({ audit: createAuditWriter(createSqlAuditStore(deps.db), () => (deps.now?.() ?? new Date()).toISOString()) });
    // facts are read by guardDeps.facts (same object): replace its methods in place
    Object.assign(rt.facts, sqlFacts(deps.db));
    out.audit = "sql"; out.facts = "sql";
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

  const billing = pickPort<BillingAdminPort>(apis.billing, "providerStatus"); if (billing) ext.billing = billing; else out.missing.push("billing admin (expose `admin` with providerStatus/listPlans/...)");
  const ai = pickPort<AiAdminPort>(apis.ai, "listModels"); if (ai) ext.ai = ai; else out.missing.push("ai admin (expose `admin` = createAiAdmin(...))");
  const documents = pickPort<DocumentsAdvisorPort>(apis.documents, "advisorList"); if (documents) ext.documents = documents; else out.missing.push("documents advisor API");
  const chat = pickPort<ChatReadPort>(apis.chat, "getTranscript"); if (chat) ext.chat = chat; else out.missing.push("chat transcript reader");
  rt.use({ ext });
  out.ports = Object.keys(ext);
  return out;
}
