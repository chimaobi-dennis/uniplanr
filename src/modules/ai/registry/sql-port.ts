/** Minimal SQL door so the same repository runs on Prisma (production) and PGlite (tests). Positional $n params. */
export interface SqlPort {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

/** Adapter for a Prisma client (structural type: no generated-client import). Schema is chosen by the adapter's search_path. */
export function sqlFromPrisma(db: { $queryRawUnsafe(query: string, ...values: unknown[]): Promise<unknown> }): SqlPort {
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await db.$queryRawUnsafe(sql, ...params);
      return (Array.isArray(r) ? r : []) as T[];
    },
  };
}

/** Adapter for PGlite (tests). */
export function sqlFromPglite(pg: { query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }): SqlPort {
  return { async query<T>(sql: string, params: unknown[] = []) { return (await pg.query<T>(sql, params)).rows; } };
}
