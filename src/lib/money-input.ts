import { z } from "zod";

/**
 * Money the way people type it: plain decimal dollars ("0.10", "0.5", "15"), converted to integers by string arithmetic, never floats.
 * USD per million tokens and budgets are stored as micro-USD (1 USD = 1,000,000); prices are stored as minor units (1 major = 100).
 */
const toUnits = (s: string, decimals: number): number => {
  const [whole = "0", frac = ""] = s.trim().split(".");
  return Number(whole) * 10 ** decimals + Number(frac.padEnd(decimals, "0"));
};

/** Dollars with up to 6 decimals to integer micro-USD: "0.10" gives 100000. */
export const usdToMicro = (s: string): number => toUnits(s, 6);
/** Major units with up to 2 decimals to integer minor units: "49.99" gives 4999. */
export const majorToMinor = (s: string): number => toUnits(s, 2);
export const microToUsd = (micro: number): string => (micro / 1e6).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
export const minorToMajor = (minor: number): string => (minor / 100).toFixed(2);

/** Zod: a dollar amount as typed (up to 6 decimals), transformed to integer micro-USD. */
export const usdMicroField = (what = "amount") =>
  z.string().trim().regex(/^\d+(\.\d{1,6})?$/, `Enter the ${what} in dollars, for example 0.10 (up to 6 decimal places)`).transform(usdToMicro);
/** Zod: a major-unit amount as typed (up to 2 decimals), transformed to integer minor units. */
export const majorMinorField = (what = "amount") =>
  z.string().trim().regex(/^\d+(\.\d{1,2})?$/, `Enter the ${what} as a plain amount, for example 49.99 (up to 2 decimal places)`).transform(majorToMinor);
