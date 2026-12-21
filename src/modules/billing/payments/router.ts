import type { ProviderConfigStore } from "./config";
import type { PaymentProvider, PaymentProviderKey } from "./types";

/**
 * Ordered providers offered for a (country, currency): enabled, supporting the
 * currency, and either listing the country or having no country restriction.
 * Admin overrides win over adapter capabilities. `preferred` (the student's
 * choice among those offered) moves to the front.
 */
export async function routeProviders(
  store: ProviderConfigStore,
  adapters: Partial<Record<PaymentProviderKey, PaymentProvider>>,
  q: { country: string; currency: string; preferred?: PaymentProviderKey },
): Promise<PaymentProviderKey[]> {
  const settings = (await store.listSettings()).filter((s) => s.enabled).sort((a, b) => a.priority - b.priority);
  const out: PaymentProviderKey[] = [];
  for (const s of settings) {
    const a = adapters[s.provider];
    if (!a) continue;
    const cap = a.capabilities();
    const currencies = s.currencies.length ? s.currencies : cap.currencies;
    const countries = s.countries.length ? s.countries : cap.countries;
    if (!currencies.includes(q.currency)) continue;
    if (countries.length && !countries.includes(q.country)) continue;
    out.push(s.provider);
  }
  if (q.preferred && out.includes(q.preferred)) return [q.preferred, ...out.filter((p) => p !== q.preferred)];
  return out;
}
