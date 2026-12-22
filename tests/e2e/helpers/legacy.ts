import type { Page } from "@playwright/test";

/** Hosts of the legacy Laravel app. The rebuild must not link to them (mailto: and plain-text mentions are fine). */
export const LEGACY_HOST = /(^|\.)uniplanr\.com$/i;

export type LinkReport = { from: string; href: string };

/** Internal hrefs (same origin, path only) and every absolute href on the current page. */
export async function collectLinks(page: Page): Promise<{ internal: string[]; external: string[] }> {
  const hrefs = await page.$$eval("a[href]", (as) => as.map((a) => (a as HTMLAnchorElement).href));
  const origin = new URL(page.url()).origin;
  const internal = new Set<string>();
  const external = new Set<string>();
  for (const h of hrefs) {
    let u: URL;
    try { u = new URL(h); } catch { continue; }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    if (u.origin === origin) internal.add(u.pathname + u.search);
    else external.add(u.href);
  }
  return { internal: [...internal], external: [...external] };
}

export const isLegacy = (href: string) => {
  try { return LEGACY_HOST.test(new URL(href).hostname); } catch { return false; }
};

/** Breadth-first crawl of internal pages from `seeds`, returning every legacy-host link found, plus pages that did not return 2xx/3xx. */
export async function crawlForLegacyLinks(page: Page, seeds: string[], limit = 60) {
  const seen = new Set<string>();
  const queue = [...seeds];
  const legacy: LinkReport[] = [];
  const broken: { path: string; status: number }[] = [];
  const skip = /^\/(api|_next|go\/)|\.(png|jpg|svg|ico|css|js|xml|txt|pdf)$/;
  while (queue.length && seen.size < limit) {
    const path = queue.shift()!;
    const key = path.split("#")[0]!;
    if (seen.has(key) || skip.test(key)) continue;
    seen.add(key);
    const res = await page.goto(key, { waitUntil: "domcontentloaded" });
    const status = res?.status() ?? 0;
    if (status >= 400) { broken.push({ path: key, status }); continue; }
    const { internal, external } = await collectLinks(page);
    for (const h of external) if (isLegacy(h)) legacy.push({ from: key, href: h });
    for (const p of internal) if (!seen.has(p)) queue.push(p);
  }
  return { visited: [...seen], legacy, broken };
}
