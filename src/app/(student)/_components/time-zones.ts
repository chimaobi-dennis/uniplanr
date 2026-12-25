import type { SelectOption } from "@/components/ui/field";

/**
 * IANA time zones for a select. Built on the server and passed down as props, so the list is the same in the server render and
 * in the browser (the two runtimes can ship different zone lists). The saved value stays selectable even when it is not listed.
 */
export function timeZoneOptions(current?: string | null): SelectOption[] {
  const supported = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const zones = new Set<string>(["UTC", ...supported]); // "UTC" is the app default and is not in the supported list
  if (current) zones.add(current);
  return [...zones].sort((a, b) => a.localeCompare(b)).map((z) => ({ value: z, label: z.replaceAll("_", " ") }));
}
