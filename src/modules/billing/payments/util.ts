import { createHmac, timingSafeEqual } from "node:crypto";
import { ProviderError, type HttpFn, type HttpRequest } from "./types";

export const hmacHex = (algo: "sha256" | "sha512", key: string, msg: string) => createHmac(algo, key).update(msg, "utf8").digest("hex");

/** Constant-time string comparison; false on length mismatch. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function form(obj: Record<string, string | number | undefined>): string {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
}

export async function callJson<T>(http: HttpFn, req: HttpRequest): Promise<T> {
  const res = await http(req);
  if (res.status >= 500) throw new ProviderError(`Provider ${res.status}`, res.status);
  let json: unknown;
  try {
    json = JSON.parse(res.body);
  } catch {
    throw new ProviderError(`Non-JSON response (${res.status})`, res.status);
  }
  if (res.status >= 400) throw new ProviderError(`Provider rejected request (${res.status})`, res.status);
  return json as T;
}

/** Default HTTP using global fetch with a timeout. Not used in tests. */
export const fetchHttp: HttpFn = async (req) => {
  const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal: AbortSignal.timeout(15_000) });
  return { status: res.status, body: await res.text() };
};

/** Zero-decimal currencies (Stripe): amount is already in the smallest unit. We store minor units uniformly. */
export const lower = (s: string) => s.toLowerCase();

const ZERO_DECIMAL = new Set(["JPY", "KRW", "UGX", "VND", "XAF", "XOF", "RWF"]);
/** Our integer minor units to the decimal major units some APIs expect. */
export function minorToMajor(amountMinor: number, currency: string): number {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? amountMinor : Math.round(amountMinor) / 100;
}
export function majorToMinor(amount: number, currency: string): number {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? Math.round(amount) : Math.round(amount * 100);
}
