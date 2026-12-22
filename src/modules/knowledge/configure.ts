import type { ModuleDeps } from "@/server/ports";
import type { KnowledgeApi } from "./api";
import { SqlKnowledgeRepository, type KSql } from "./pg";
import { createKnowledgeReal } from "./real";
import { bundledKnowledge } from "./seed-data";
import type { KnowledgeRepository } from "./store";

type G = typeof globalThis & { __uniplanr_knowledge?: KnowledgeApi };
const g = globalThis as G;

export function getConfiguredKnowledge(): KnowledgeApi {
  if (!g.__uniplanr_knowledge) throw new Error("Knowledge module is not configured: the composition root must call configureKnowledge(deps) first.");
  return g.__uniplanr_knowledge;
}
export function setConfiguredKnowledge(api: KnowledgeApi | undefined) { g.__uniplanr_knowledge = api; }

function sqlFromPrisma(client: unknown): KSql {
  const c = client as { $queryRawUnsafe(s: string, ...v: unknown[]): Promise<unknown>; $executeRawUnsafe(s: string, ...v: unknown[]): Promise<unknown> };
  return { async query<T>(s: string, p: unknown[] = []) { return (await c.$queryRawUnsafe(s, ...p)) as T[]; }, async exec(s: string, p: unknown[] = []) { await c.$executeRawUnsafe(s, ...p); } };
}

/** Seeds the bundled draft entries only when the table is empty. */
export async function seedKnowledge(repo: KnowledgeRepository): Promise<number> {
  if ((await repo.list()).length) return 0;
  const entries = bundledKnowledge();
  for (const e of entries) await repo.put(e);
  return entries.length;
}

export function configureKnowledge(deps: ModuleDeps, opts: { autoSeed?: boolean } = {}): void {
  configureKnowledgeWith(deps.db ? new SqlKnowledgeRepository(sqlFromPrisma(deps.db)) : undefined, deps.now, opts);
}
export function configureKnowledgeWith(repo: KnowledgeRepository | undefined, now: () => Date = () => new Date(), opts: { autoSeed?: boolean } = {}): void {
  const api = createKnowledgeReal(repo, () => now().toISOString());
  const ready = repo && opts.autoSeed !== false ? seedKnowledge(repo).catch(() => 0) : Promise.resolve(0);
  g.__uniplanr_knowledge = new Proxy(api, { get(t, k, r) { const v = Reflect.get(t, k, r); return typeof v === "function" ? async (...a: unknown[]) => { await ready; return (v as (...x: unknown[]) => unknown)(...a); } : v; } });
}
