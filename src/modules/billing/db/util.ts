import type { PrismaClient } from "@/generated/prisma/client";

export type Db = PrismaClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string | null | undefined): s is string => !!s && UUID.test(s);
export const needUuid = (s: string, what: string): string => {
  if (!isUuid(s)) throw new Error(`${what} must be a uuid`);
  return s;
};
/** Prisma unique-constraint violation. */
export const isUnique = (e: unknown): boolean => (e as { code?: string } | null)?.code === "P2002";
export const periodKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
export const bytes = (s: string) => Buffer.from(s, "utf8") as unknown as Uint8Array<ArrayBuffer>;
export const text = (b: Uint8Array) => Buffer.from(b).toString("utf8");
