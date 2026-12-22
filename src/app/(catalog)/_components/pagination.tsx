import Link from "next/link";
import { toSearchString, type CatalogQuery } from "../_lib/search";

export function Pagination({ q, page, pages, base = "/programs" }: { q: CatalogQuery; page: number; pages: number; base?: string }) {
  if (pages <= 1) return null;
  const href = (n: number) => `${base}${toSearchString(q, { page: n })}`;
  return (
    <nav aria-label="Pagination" className="mt-10 flex items-center justify-center gap-4 text-sm">
      {page > 1 ? <Link href={href(page - 1)} rel="prev" className="rounded-full border border-ink/20 px-4 py-2 hover:bg-ink/5">Previous</Link> : <span />}
      <span aria-current="page">Page {page} of {pages}</span>
      {page < pages ? <Link href={href(page + 1)} rel="next" className="rounded-full border border-ink/20 px-4 py-2 hover:bg-ink/5">Next</Link> : <span />}
    </nav>
  );
}
