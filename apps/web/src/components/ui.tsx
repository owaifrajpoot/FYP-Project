import type { ReactNode } from "react";

import type { ExamStatus, PointStatus } from "../lib/types";

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : String(error);
  return (
    <p role="alert" className="rounded-md border border-marking/40 bg-marking-soft px-3 py-2 text-sm text-marking">
      {message}
    </p>
  );
}

export function PageTitle({ children, back }: { children: ReactNode; back?: ReactNode }) {
  return (
    <div className="mb-6">
      {back && <div className="mb-2 text-sm text-ink-soft">{back}</div>}
      <h1 className="text-2xl font-bold tracking-tight text-ink">{children}</h1>
    </div>
  );
}

const EXAM_STATUS: Record<ExamStatus, string> = {
  draft: "Setting up",
  rubric_locked: "Ready to grade",
  grading: "Grading",
  review: "In review",
  finalised: "Finalised",
};

export function ExamStatusText({ status }: { status: ExamStatus }) {
  return <span className="text-sm text-ink-soft">{EXAM_STATUS[status]}</span>;
}

const POINT_STATUS: Record<PointStatus, { label: string; className: string }> = {
  covered: { label: "Covered", className: "bg-verified-soft text-verified" },
  partial: { label: "Partly covered", className: "bg-caution-soft text-caution" },
  missing: { label: "Missing", className: "bg-paper text-ink-soft border border-rule" },
  contradicted: { label: "Contradicted", className: "bg-marking-soft text-marking" },
};

export function PointStatusBadge({ status }: { status: PointStatus }) {
  const s = POINT_STATUS[status];
  return <span className={`rounded px-2 py-0.5 text-xs font-semibold ${s.className}`}>{s.label}</span>;
}

/** A mark written the way an examiner writes it: red ink, circled. */
export function RedMark({ value, max, size = "md" }: { value: number; max: number; size?: "md" | "lg" }) {
  const big = size === "lg";
  return (
    <span
      className={`inline-flex items-baseline justify-center rounded-full border-2 border-marking font-semibold text-marking ${
        big ? "min-w-20 px-4 py-2 text-2xl" : "min-w-12 px-2 py-0.5 text-sm"
      }`}
      aria-label={`${value} out of ${max} marks`}
    >
      {value}
      <span className={big ? "ml-1 text-base" : "ml-0.5 text-xs"}>/{max}</span>
    </span>
  );
}
