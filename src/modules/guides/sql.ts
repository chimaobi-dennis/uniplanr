/**
 * Minimal SQL port so repositories run on Prisma (`$queryRawUnsafe`) in production and on PGlite in tests.
 * Parameters are positional ($1...) with explicit casts in the SQL text.
 */
export interface SqlDb {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string, params?: unknown[]): Promise<void>;
}

interface PrismaLike {
  $queryRawUnsafe(sql: string, ...values: unknown[]): Promise<unknown>;
  $executeRawUnsafe(sql: string, ...values: unknown[]): Promise<unknown>;
}
export function sqlFromPrisma(client: unknown): SqlDb {
  const c = client as PrismaLike;
  return {
    async query<T>(sql: string, params: unknown[] = []) { return (await c.$queryRawUnsafe(sql, ...params)) as T[]; },
    async exec(sql: string, params: unknown[] = []) { await c.$executeRawUnsafe(sql, ...params); },
  };
}

export const iso = (v: unknown): string | undefined => (v == null ? undefined : v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
export const json = (v: unknown) => JSON.stringify(v ?? null);
