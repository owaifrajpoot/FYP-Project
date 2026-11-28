import { AlertCircle, Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { errorMessage } from "../lib/api";
import type { Tone } from "../lib/format";

const TONES: Record<Tone, string> = {
  neutral: "bg-line/70 text-muted",
  primary: "bg-primary-soft text-primary-dark",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  mark: "bg-mark-soft text-mark",
};

export function Pill({ tone = "neutral", children, dot = true }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

/** A mark written the way an examiner writes it: red ink, circled. The one place red is used for numbers. */
export function RedMark({ value, max, size = "md" }: { value: number | null; max: number | null; size?: "sm" | "md" | "lg" }) {
  const cls = {
    sm: "min-w-11 px-2 py-0.5 text-[13px] border-[1.5px]",
    md: "min-w-14 px-2.5 py-1 text-base border-2",
    lg: "min-w-24 px-5 py-2 text-3xl border-[2.5px]",
  }[size];
  if (value === null) {
    return <span className="inline-flex items-baseline justify-center rounded-[999px] border border-dashed border-line-strong px-3 py-1 text-xs font-semibold text-faint">Not marked</span>;
  }
  return (
    <span
      className={`inline-flex -rotate-2 items-baseline justify-center rounded-[999px] border-mark font-display font-bold text-mark ${cls}`}
      aria-label={value === null ? "Not marked yet" : `${value} out of ${max} marks`}
    >
      {value === null ? "–" : Number.isInteger(value) ? value : value.toFixed(1)}
      <span className={size === "lg" ? "ml-1 text-base font-semibold" : "ml-0.5 text-[0.7em] font-semibold"}>/{max ?? "–"}</span>
    </span>
  );
}

/** Confidence shown as a short bar: teachers read the bar, the number is there for precision. */
export function Confidence({ value, threshold = 0.75 }: { value: number | null; threshold?: number }) {
  if (value === null) return <span className="text-xs text-faint">—</span>;
  const tone = value >= threshold ? "bg-ok" : value >= threshold - 0.25 ? "bg-warn" : "bg-mark";
  return (
    <span className="inline-flex items-center gap-2" title={`AI confidence ${Math.round(value * 100)}%`}>
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-line" aria-hidden>
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.max(4, value * 100)}%` }} />
      </span>
      <span className="w-9 text-xs tabular-nums text-muted">{Math.round(value * 100)}%</span>
    </span>
  );
}

export function ErrorNote({ error, className = "" }: { error: unknown; className?: string }) {
  if (!error) return null;
  return (
    <p role="alert" className={`flex items-start gap-2 rounded-lg bg-mark-soft px-3 py-2 text-sm text-mark ${className}`}>
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      {errorMessage(error)}
    </p>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return <Loader2 className={`animate-spin ${className}`} aria-hidden />;
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-faint" role="status">
      <Spinner /> {label}…
    </div>
  );
}

export function Skeleton({ className }: { className: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {back && <div className="mb-2 text-sm text-muted">{back}</div>}
        <h1 className="text-[28px] leading-tight font-bold text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-[14px] border border-dashed border-line-strong px-6 py-12 text-center">
      {icon && <div className="mb-3 text-faint">{icon}</div>}
      <p className="font-display text-lg font-semibold text-ink">{title}</p>
      {children && <div className="mt-1 max-w-md text-sm text-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "warn" | "ok" | "mark" }) {
  const color = tone === "warn" ? "text-warn" : tone === "ok" ? "text-ok" : tone === "mark" ? "text-mark" : "text-ink";
  return (
    <div className="panel px-5 py-4">
      <p className="text-[13px] text-muted">{label}</p>
      <p className={`mt-1 font-display text-3xl font-bold tabular-nums ${color}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-faint">{hint}</p>}
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label className="label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-faint">{hint}</p>}
    </div>
  );
}
