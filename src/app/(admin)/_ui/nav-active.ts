/** The nav entry for the current page: the longest href that is the path or a parent of it (so /admin/system/audit marks "Audit log", not "System"). */
export function activeHref(pathname: string, hrefs: readonly string[]): string | null {
  let best: string | null = null;
  for (const h of hrefs) if ((pathname === h || pathname.startsWith(`${h}/`)) && (!best || h.length > best.length)) best = h;
  return best;
}
