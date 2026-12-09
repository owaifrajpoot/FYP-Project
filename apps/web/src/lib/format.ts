import type { ExamStatus, ScriptStatus } from "./types";

/** Product name, shown in the UI. Change it here. */
export const APP_NAME = "Fairmark";

export const num = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined ? "—" : Number.isInteger(n) ? String(n) : n.toFixed(digits);

export const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${Math.round(n * 100)}%`);

export function when(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  const diff = (Date.now() - date.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export const bytes = (n: number) =>
  n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export const EXAM_STATUS: Record<ExamStatus, { label: string; tone: Tone }> = {
  draft: { label: "Setting up", tone: "neutral" },
  rubric_locked: { label: "Ready for scripts", tone: "primary" },
  grading: { label: "Marking", tone: "warn" },
  review: { label: "In review", tone: "warn" },
  finalised: { label: "Finalised", tone: "ok" },
};

export const SCRIPT_STATUS: Record<ScriptStatus, { label: string; tone: Tone }> = {
  needs_identity: { label: "Confirm student", tone: "warn" },
  processing: { label: "Processing", tone: "neutral" },
  needs_check: { label: "Check transcript", tone: "warn" },
  grading: { label: "Marking", tone: "primary" },
  graded: { label: "Ready to review", tone: "primary" },
  approved: { label: "Approved", tone: "ok" },
};

export type Tone = "neutral" | "primary" | "ok" | "warn" | "mark";

export const ACTIONS: Record<string, string> = {
  "exam.create": "created the exam",
  "exam.delete": "deleted an exam",
  "rubric.draft": "drafted a rubric with AI",
  "rubric.lock": "locked a rubric",
  "batch.upload": "uploaded scanned scripts",
  "script.typed": "added typed answers",
  "script.assign": "assigned a script to a student",
  "script.approve": "approved a script",
  "script.reopen": "reopened a script",
  "script.delete": "deleted a script",
  "script.merge": "joined an extra sheet to the paper before it",
  "script.dismiss_flag": "dismissed a warning",
  "answer.transcript_confirm": "confirmed a transcript",
  "grade.override": "changed a mark",
  "grade.regrade_decision": "decided which re-marked result stands",
  "consistency.resolve": "resolved a consistency finding",
  "user.register": "created an account",
  "user.password_change": "changed their password",
  "admin.user_create": "created a user",
  "admin.user_update": "updated a user",
  "admin.password_reset": "reset a password",
  "admin.settings_update": "changed system settings",
};

/** "Dr. Sana Malik" -> "Sana": skip honorifics so greetings read naturally. */
export function firstName(name: string) {
  const parts = name.split(/\s+/).filter((w) => w && !/^(dr|mr|mrs|ms|miss|prof|sir|engr)\.?$/i.test(w));
  return parts[0] ?? name;
}
