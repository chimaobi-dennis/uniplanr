/** Shared admin UI (WS-J1). Server-component friendly, no client JS, usable at 1024px. WS-C's DataTable/AdminShell can replace these later. */
import Link from "next/link";
import type { ReactNode } from "react";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/modules/admin";
import { SubmitButton } from "@/components/ui/submit-button";
import { Form } from "@/components/ui/form";
import { failure, type FormState } from "@/components/ui/form-state";

export function PageHeader({ title, desc, actions }: { title: string; desc?: string; actions?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="font-display text-2xl font-semibold">{title}</h1>{desc && <p className="mt-1 max-w-2xl text-sm text-muted">{desc}</p>}</div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </header>
  );
}
export const Card = ({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) => (
  <section className={`rounded-xl border border-black/10 bg-white p-4 ${className}`}>{title && <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>}{children}</section>
);
export const Stat = ({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) => (
  <div className="rounded-xl border border-black/10 bg-white p-4"><div className="text-xs uppercase tracking-wide text-muted">{label}</div><div className="mt-1 text-2xl font-semibold">{value}</div>{hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}</div>
);
export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty?: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-black/10 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="bg-black/[0.03] text-xs uppercase tracking-wide text-muted"><tr>{head.map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-black/5">{children}</tbody>
      </table>
      {empty && <p className="p-4 text-sm text-muted">{empty}</p>}
    </div>
  );
}
export const Td = ({ children, className = "" }: { children?: ReactNode; className?: string }) => <td className={`px-3 py-2 align-top ${className}`}>{children}</td>;
const TONES = { green: "bg-emerald-100 text-emerald-800", red: "bg-red-100 text-red-800", amber: "bg-amber-100 text-amber-900", gray: "bg-black/5 text-ink-soft", blue: "bg-sky-100 text-sky-800" } as const;
export const Badge = ({ children, tone = "gray" }: { children: ReactNode; tone?: keyof typeof TONES }) => <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;
export const statusTone = (s: string): keyof typeof TONES => (["active", "paid", "ok", "delivered", "sent", "verified", "set", "closed"].includes(s) ? "green" : ["failed", "suspended", "bounced", "disputed", "disabled", "open"].includes(s) ? "red" : ["pending", "queued", "needs_changes", "draft", "in_review", "running"].includes(s) ? "amber" : "gray");

/** One focus style for the admin area: a dark outline with a gap, only for keyboard focus. (The yellow ring used before was too faint on white.) */
export const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
/** The one input style. Exported for pages that write their own <input>, <select> or <textarea> (inside `Labeled`, or with an aria-label). */
export const inputCls = `w-full rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm focus-visible:border-ink ${focusRing}`;
/** Button looks for a <Link> or a SubmitButton: `btn` is the quiet one, `btnPrimary` the main action. */
export const btn = `inline-flex items-center rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm font-medium hover:bg-black/5 ${focusRing}`;
export const btnPrimary = `inline-flex items-center rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-white hover:bg-ink-soft ${focusRing}`;
/** A label around any control passed as children (a select with its own options, a textarea, a checkbox). The control sits inside the <label>, so it is tied to it. Use `Field` when a plain input is enough. */
export function Labeled({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (<label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{children}{hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}</label>);
}
export function Field({ label, name, type = "text", defaultValue, required, help, placeholder, min, max, minLength, inputMode }: { label: string; name: string; type?: string; defaultValue?: string | number; required?: boolean; help?: string; placeholder?: string; min?: number; max?: number; minLength?: number; inputMode?: "decimal" | "numeric" | "text" }) {
  return (<label className="block text-sm"><span className="mb-1 block font-medium">{label}</span><input className={inputCls} name={name} type={type} defaultValue={defaultValue} required={required} placeholder={placeholder} min={min} max={max} minLength={minLength} inputMode={inputMode} autoComplete="off" />{help && <span className="mt-0.5 block text-xs text-muted">{help}</span>}</label>);
}
export function TextArea({ label, name, defaultValue, rows = 5, required }: { label: string; name: string; defaultValue?: string; rows?: number; required?: boolean }) {
  return (<label className="block text-sm"><span className="mb-1 block font-medium">{label}</span><textarea className={inputCls} name={name} rows={rows} defaultValue={defaultValue} required={required} /></label>);
}
export function Select({ label, name, options, defaultValue, allowEmpty }: { label: string; name: string; options: readonly (string | { value: string; label: string })[]; defaultValue?: string; allowEmpty?: string }) {
  return (<label className="block text-sm"><span className="mb-1 block font-medium">{label}</span><select className={inputCls} name={name} defaultValue={defaultValue ?? ""}>{allowEmpty != null && <option value="">{allowEmpty}</option>}{options.map((o) => { const v = typeof o === "string" ? o : o.value; return <option key={v} value={v}>{typeof o === "string" ? o : o.label}</option>; })}</select></label>);
}
/** Dangerous actions need a reason (ADMIN_PLAN §4). */
export const ReasonField = ({ label = "Reason (kept in the audit log)" }: { label?: string }) => <Field label={label} name="reason" required minLength={5} placeholder="At least 5 characters" help="Required, at least 5 characters. It is kept in the audit log." />;
export const Hidden = ({ name, value }: { name: string; value: string | number }) => <input type="hidden" name={name} value={value} />;
export const Submit = ({ children, danger }: { children: ReactNode; danger?: boolean }) => (
  <SubmitButton className={`rounded-lg px-3 py-1.5 text-sm font-medium ${focusRing} ${danger ? "bg-red-600 text-white hover:bg-red-700" : "bg-ink text-white hover:bg-ink-soft"}`}>{children}</SubmitButton>
);
export const LinkButton = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className={btn}>{children}</Link>;
/** Collapsible action form: keeps tables tidy and makes the action a deliberate click. */
export function ActionForm({ title, action, children, danger, button }: { title: string; action: (prev: FormState, fd: FormData) => Promise<FormState>; children: ReactNode; danger?: boolean; button?: string }) {
  return (
    <details className="rounded-lg border border-black/10 bg-white"><summary className="cursor-pointer select-none px-3 py-1.5 text-sm font-medium">{title}</summary>
      <Form action={action} className="grid gap-3 border-t border-black/10 p-3">{children}<div><Submit danger={danger}>{button ?? title}</Submit></div></Form>
    </details>
  );
}
/** The current query string with some keys changed or removed (undefined removes). One-off messages (`ok`, `error`) never carry over. */
export function hrefWith(path: string, sp: { [k: string]: string | string[] | undefined }, patch: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) { const x = Array.isArray(v) ? v[0] : v; if (x && k !== "ok" && k !== "error" && !(k in patch)) qs.set(k, x); }
  for (const [k, v] of Object.entries(patch)) if (v !== undefined && v !== "") qs.set(k, String(v));
  const q = qs.toString();
  return q ? `${path}?${q}` : path;
}
/**
 * Previous / next for a server-paginated list. Plain links, so it works without JavaScript and keeps every filter in the URL.
 * `sizes` are the allowed page sizes (PAGE_SIZES from the admin module).
 */
export function Pager({ path, sp, page, pages, total, pageSize, sizes, noun = "rows" }: { path: string; sp: { [k: string]: string | string[] | undefined }; page: number; pages: number; total: number; pageSize: number; sizes?: readonly number[]; noun?: string }) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1, to = Math.min(total, page * pageSize);
  const link = `rounded-lg border border-black/15 bg-white px-3 py-1.5 text-sm font-medium hover:bg-black/5 ${focusRing}`;
  const off = "rounded-lg border border-black/10 px-3 py-1.5 text-sm font-medium text-muted";
  return (
    <nav aria-label="Pagination" className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
      <p role="status">{total === 0 ? `No ${noun}` : `${from}–${to} of ${total} ${noun}`} · page {page} of {pages}</p>
      <div className="flex flex-wrap items-center gap-2">
        {sizes && <span className="flex items-center gap-1 text-muted">Per page:{sizes.map((n) => <Link key={n} href={hrefWith(path, sp, { pageSize: n, page: undefined })} aria-current={n === pageSize ? "true" : undefined} className={`rounded px-1.5 py-0.5 ${focusRing} ${n === pageSize ? "bg-ink font-medium text-white" : "underline"}`}>{n}</Link>)}</span>}
        {page > 1 ? <Link rel="prev" href={hrefWith(path, sp, { page: page - 1 })} className={link}>Previous</Link> : <span aria-disabled="true" className={off}>Previous</span>}
        {page < pages ? <Link rel="next" href={hrefWith(path, sp, { page: page + 1 })} className={link}>Next</Link> : <span aria-disabled="true" className={off}>Next</span>}
      </div>
    </nav>
  );
}
/**
 * The confirmation step for an action that touches many records or cannot be undone: the text says what will happen and to how many,
 * and the box must be ticked. Works without JavaScript; the server action checks `confirm` again (see `confirmed` in catalog/_lib/run).
 */
export const ConfirmCheck = ({ children }: { children: ReactNode }) => (
  <label className="flex items-start gap-2 text-sm font-medium"><input type="checkbox" name="confirm" value="yes" required className={`mt-0.5 size-4 ${focusRing}`} /><span>{children}</span></label>
);
export function Notice({ sp }: { sp: { ok?: string; error?: string } }) {
  if (sp.error) return <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{sp.error}</p>;
  if (sp.ok) return <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Done{sp.ok !== "1" ? `: ${sp.ok}` : ""}.</p>;
  return null;
}
export const money = (minor: number, currency = "USD") => new Intl.NumberFormat("en", { style: "currency", currency }).format(minor / 100);
export const usd = (micro: number) => new Intl.NumberFormat("en", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(micro / 1_000_000);
export const when = (iso?: string) => (iso ? iso.slice(0, 16).replace("T", " ") : "—");
export const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");
export const num = (fd: FormData, k: string) => Number(fd.get(k) ?? 0);

/**
 * Turns an adminAction result into what the form needs: success redirects with ?ok=1 (the form is done, so it starts empty);
 * a validation or save error is RETURNED with everything that was typed, so the form keeps its values and shows the error
 * next to the field and in a summary. Never thrown for expected errors. `back` builds the return path from the form.
 * Used inside "use server" files: export const x = formAction(adminAction(...), (fd) => "/users/...").
 */
export function formAction<R>(run: (raw: unknown) => Promise<ActionResult<R>>, back: (fd: FormData) => string) {
  return async (_prev: FormState, fd: FormData): Promise<FormState> => {
    const res = await run(fd);
    const path = back(fd);
    if (!res.ok) {
      const details = res.error.details as { fieldErrors?: Record<string, string> } | undefined;
      const fieldErrors = details?.fieldErrors ?? (res.error.field ? { [res.error.field]: res.error.message } : undefined);
      return failure(fd, { formError: res.error.message, fieldErrors });
    }
    revalidatePath(path.split("?")[0]!);
    redirect(`${path}${path.includes("?") ? "&" : "?"}ok=1`);
  };
}
export type SP = Promise<{ [k: string]: string | string[] | undefined }>;
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
