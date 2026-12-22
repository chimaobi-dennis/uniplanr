import type { ModuleDeps } from "@/server/ports";
import type { PaymentProviderKey } from "./payments/types";
import { createBillingParticipant } from "./participant";
import { createPrismaRuntime, createRuntime, memoryStores, type AuditEntry } from "./runtime";
import { getBillingRuntime, setBillingRuntime } from "./real";
import type { Db } from "./db/util";
import { globalSingleton } from "@/modules/_shared/singleton";

const sinkHolder = () => globalSingleton("billing.auditSink", () => ({ fn: null as null | ((e: AuditEntry) => void | Promise<void>) }));
/** Bootstrap hook: route vault and provider-credential audit events to the admin audit writer. */
export function setBillingAuditSink(fn: (e: AuditEntry) => void | Promise<void>): void {
  sinkHolder().fn = fn;
}
const audit = (e: AuditEntry) => sinkHolder().fn?.(e);

/**
 * Composition hook (WS-R `configure<Name>(deps)`): picks Prisma repositories when `deps.db` is set,
 * otherwise in-memory ones. Master keys come from UNIPLANR_MASTER_KEYS and are read lazily.
 */
export function configureBilling(deps: ModuleDeps): void {
  const common = { now: deps.now, audit };
  // The student sees every reveal in their sharing history (ids and the advisor's role, never the login).
  const noteReveal = async (studentId: string, applicationId: string) => {
    const raw = deps.db as unknown as { $executeRawUnsafe?(sql: string, ...v: unknown[]): Promise<number> } | null;
    if (!raw?.$executeRawUnsafe) return;
    await raw.$executeRawUnsafe("INSERT INTO portal_share_event (id, user_id, guide_id, at, action, by_role) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, now(), 'revealed_by_advisor', 'advisor')", studentId, applicationId);
  };
  setBillingRuntime(deps.db ? createPrismaRuntime(deps.db as Db, { ...common, notifyStudentOfReveal: noteReveal }) : createRuntime({ ...common, stores: memoryStores() }));
}

const PROVIDERS: PaymentProviderKey[] = ["stripe", "paystack", "flutterwave", "remita"];

/** Webhook entry for `/api/webhooks/<provider>` (raw body, unparsed). */
export async function handleWebhook(provider: string, req: { headers: Record<string, string | undefined>; rawBody: string }) {
  if (!PROVIDERS.includes(provider as PaymentProviderKey)) return { handled: false as const, reason: "unknown_provider" };
  return getBillingRuntime().orders.handleWebhook(provider as PaymentProviderKey, req);
}

/** GDPR participant for accounts (export orders and terms; delete = purge vault, anonymise orders). */
export function getDataParticipant() {
  const rt = getBillingRuntime();
  return createBillingParticipant({ orders: rt.orders, vault: rt.vault });
}
