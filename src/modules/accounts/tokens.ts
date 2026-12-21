import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export const newToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");
export const hashToken = (t: string): string => createHash("sha256").update(t).digest("hex");
export const newId = (prefix: string): string => `${prefix}_${randomBytes(10).toString("hex")}`;
export const numericCode = (digits = 6): string => String(randomInt(0, 10 ** digits)).padStart(digits, "0");
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
