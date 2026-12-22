/**
 * EU/EEA/Switzerland: Swedish master's tuition exemption applies to citizens of these countries.
 * Source note: membership lists are public facts; the exact Swedish fee rule (incl. residence-permit
 * exceptions) must be checked on universityadmissions.se / the knowledge base. status: unverified-rule.
 */
export const EU_EEA_CH: ReadonlySet<string> = new Set([
  "AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE",
  "IS","LI","NO","CH",
]);
export const isEuEeaCh = (nationality: string): boolean => EU_EEA_CH.has(nationality);
