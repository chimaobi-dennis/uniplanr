import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";

export const newToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");
export const hashToken = (t: string): string => createHash("sha256").update(t).digest("hex");
/** Ids are UUIDs (schema v2 uses uuid columns). The prefix is kept in the signature for readability at call sites only. */
export const newId = (prefix: string): string => {
  void prefix;
  return randomUUID();
};
export const numericCode = (digits = 6): string => String(randomInt(0, 10 ** digits)).padStart(digits, "0");
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
