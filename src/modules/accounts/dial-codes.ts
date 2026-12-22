/** Country dial codes for the phone picker (ISO alpha-2 → calling code). Extend as markets open; unknown numbers are rejected. */
export const DIAL_CODES: Record<string, string> = {
  NG: "234", GH: "233", KE: "254", ZA: "27", EG: "20", MA: "212", TZ: "255", UG: "256", ET: "251", CM: "237", SN: "221", CI: "225",
  IN: "91", PK: "92", BD: "880", LK: "94", NP: "977", CN: "86", PH: "63", ID: "62", VN: "84", TR: "90", IR: "98", SA: "966", AE: "971",
  SE: "46", NO: "47", DK: "45", FI: "358", DE: "49", FR: "33", GB: "44", IE: "353", NL: "31", ES: "34", IT: "39", PL: "48",
  US: "1", CA: "1", MX: "52", BR: "55", CO: "57", AU: "61", NZ: "64",
};

/** Normalise to E.164 or return null. Accepts a national number plus ISO country, or an already-international "+..." number. */
export function toE164(input: string, country?: string): string | null {
  const raw = input.replace(/[\s\-().]/g, "");
  let digits: string;
  if (raw.startsWith("+")) digits = raw.slice(1);
  else if (raw.startsWith("00")) digits = raw.slice(2);
  else {
    const cc = country ? DIAL_CODES[country] : undefined;
    if (!cc) return null;
    digits = cc + raw.replace(/^0+/, "");
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}
export function countryOfE164(e164: string): string | null {
  const d = e164.slice(1);
  const hit = Object.entries(DIAL_CODES).filter(([, cc]) => d.startsWith(cc)).sort((a, b) => b[1].length - a[1].length)[0];
  return hit ? hit[0] : null;
}
