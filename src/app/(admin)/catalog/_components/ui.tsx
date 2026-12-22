import type { ReactNode } from "react";
import Link from "next/link";

export function PageHeader({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-neutral-200 pb-3">
      <div><h1 className="text-xl font-semibold">{title}</h1>{sub && <p className="text-sm text-neutral-600">{sub}</p>}</div>
      <div className="flex gap-2">{actions}</div>
    </header>
  );
}
export function Flash({ ok, error }: { ok?: string; error?: string }) {
  if (error) return <p role="alert" className="mb-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>;
  if (ok) return <p role="status" className="mb-3 rounded border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-800">Saved.</p>;
  return null;
}
export const btn = "inline-flex items-center rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50 focus-visible:outline focus-visible:outline-2";
export const btnPrimary = "inline-flex items-center rounded bg-neutral-900 px-3 py-1.5 text-sm text-white hover:bg-neutral-700 focus-visible:outline focus-visible:outline-2";
export const input = "w-full rounded border border-neutral-300 px-2 py-1 text-sm";
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{children}{hint && <span className="mt-0.5 block text-xs text-neutral-500">{hint}</span>}</label>;
}
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "good" | "warn" | "bad" }) {
  const c = { neutral: "bg-neutral-100 text-neutral-800", good: "bg-green-100 text-green-800", warn: "bg-amber-100 text-amber-900", bad: "bg-red-100 text-red-800" }[tone];
  return <span className={`inline-block rounded px-2 py-0.5 text-xs ${c}`}>{children}</span>;
}
export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead className="border-b border-neutral-300 text-xs uppercase text-neutral-500"><tr>{head.map((h) => <th key={h} scope="col" className="px-2 py-2">{h}</th>)}</tr></thead>
      <tbody className="divide-y divide-neutral-200">{children}</tbody>
    </table></div>
  );
}
export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return <section className="mb-4 rounded border border-neutral-200 bg-white p-4">{title && <h2 className="mb-3 text-sm font-semibold">{title}</h2>}{children}</section>;
}
export function Reason() {
  return <Field label="Reason (audit log)"><input name="reason" className={input} placeholder="Why this change" /></Field>;
}
export { Link };
export type SP = Promise<Record<string, string | string[] | undefined>>;
export const sp1 = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
