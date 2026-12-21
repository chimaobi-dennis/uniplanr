"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "./cn";

type FieldShell = { label: string; hint?: string; error?: string; hideLabel?: boolean };

const control =
  "w-full rounded-xl border bg-white px-4 py-2.5 text-sm text-ink placeholder:text-muted/70 disabled:bg-ink/5 disabled:opacity-70";

function Shell({ id, label, hint, error, hideLabel, required, children }: FieldShell & { id: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={cn("block text-sm font-medium", hideLabel && "sr-only")}>
        {label}
        {required && <span aria-hidden className="text-danger"> *</span>}
      </label>
      {children}
      {hint && !error && <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-err`} role="alert" className="text-xs font-medium text-danger">{error}</p>}
    </div>
  );
}

function describedBy(id: string, p: FieldShell) {
  return p.error ? `${id}-err` : p.hint ? `${id}-hint` : undefined;
}

export function Input({ label, hint, error, hideLabel, className, ...props }: FieldShell & ComponentProps<"input">) {
  const id = useId();
  return (
    <Shell id={id} label={label} hint={hint} error={error} hideLabel={hideLabel} required={props.required}>
      <input id={id} {...props} aria-invalid={!!error || undefined} aria-describedby={describedBy(id, { label, hint, error })} className={cn(control, error ? "border-danger" : "border-ink/20", className)} />
    </Shell>
  );
}

export function Textarea({ label, hint, error, hideLabel, className, rows = 4, ...props }: FieldShell & ComponentProps<"textarea">) {
  const id = useId();
  return (
    <Shell id={id} label={label} hint={hint} error={error} hideLabel={hideLabel} required={props.required}>
      <textarea id={id} rows={rows} {...props} aria-invalid={!!error || undefined} aria-describedby={describedBy(id, { label, hint, error })} className={cn(control, error ? "border-danger" : "border-ink/20", className)} />
    </Shell>
  );
}

export type SelectOption = { value: string; label: string; disabled?: boolean };

export function Select({ label, hint, error, hideLabel, className, options, placeholder, ...props }: FieldShell & Omit<ComponentProps<"select">, "children"> & { options: SelectOption[]; placeholder?: string }) {
  const id = useId();
  return (
    <Shell id={id} label={label} hint={hint} error={error} hideLabel={hideLabel} required={props.required}>
      <select id={id} {...props} aria-invalid={!!error || undefined} aria-describedby={describedBy(id, { label, hint, error })} className={cn(control, "appearance-auto", error ? "border-danger" : "border-ink/20", className)}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>
        ))}
      </select>
    </Shell>
  );
}

export function Checkbox({ label, hint, className, ...props }: { label: ReactNode; hint?: string } & Omit<ComponentProps<"input">, "type">) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <input id={id} type="checkbox" {...props} aria-describedby={hint ? `${id}-hint` : undefined} className="mt-0.5 size-5 shrink-0 accent-ink" />
      <div>
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        {hint && <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>}
      </div>
    </div>
  );
}

export function Switch({ label, checked, onCheckedChange, disabled, className }: { label: string; checked: boolean; onCheckedChange: (v: boolean) => void; disabled?: boolean; className?: string }) {
  const id = useId();
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-ink" : "bg-ink/25")}
      >
        <span aria-hidden className={cn("absolute top-1 size-5 rounded-full transition-all", checked ? "left-6 bg-brand" : "left-1 bg-white")} />
      </button>
      <span id={`${id}-l`} className="text-sm font-medium">{label}</span>
    </div>
  );
}
