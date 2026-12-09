import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import type { Exam, Question } from "../lib/types";

interface Step {
  label: string;
  why: string;
  to: string;
  action: string;
  done: boolean;
  /** Steps that only apply sometimes are shown only when there is something to do. */
  optional?: boolean;
}

export function checklistSteps(examId: string, exam: Exam, questions: Question[]): Step[] {
  const p = exam.progress;
  const locked = questions.filter((q) => q.rubric?.locked).length;
  const firstUnlocked = questions.find((q) => !q.rubric?.locked);
  const scripts = p?.scripts ?? 0;
  const base = `/exams/${examId}`;
  return [
    {
      label: "Add the questions",
      why: "Each theory question with its marks and your model answer.",
      to: `${base}/questions`,
      action: "Add questions",
      done: questions.length > 0,
    },
    {
      label: "Lock every rubric",
      why: "The marking scheme every paper is marked against. The AI drafts it; you check and lock it.",
      to: firstUnlocked ? `${base}/questions/${firstUnlocked._id}/rubric` : `${base}/questions`,
      action: questions.length ? `Lock rubric ${locked + 1} of ${questions.length}` : "Open questions",
      done: questions.length > 0 && locked === questions.length,
    },
    {
      label: "Add the class list",
      why: "Roll numbers and names, from Excel or CSV. Papers are matched to it.",
      to: `${base}/students`,
      action: "Upload class list",
      done: (p?.students ?? 0) > 0,
    },
    {
      label: "Upload the scanned papers",
      why: "One PDF, papers sorted by roll number. Reading and marking run by themselves.",
      to: `${base}/scripts`,
      action: "Upload papers",
      done: scripts > 0,
    },
    {
      label: "Confirm unsure students",
      why: "Papers whose name, roll number or sheet count didn't agree.",
      to: `${base}/identity`,
      action: `Confirm ${p?.needsIdentity ?? 0} paper${p?.needsIdentity === 1 ? "" : "s"}`,
      done: scripts > 0 && !p?.needsIdentity,
      optional: true,
    },
    {
      label: "Check flagged transcripts",
      why: "Words the AI couldn't read for sure. Marking waits for your check.",
      to: `${base}/scripts?filter=attention`,
      action: `Check ${p?.needsCheck ?? 0} answer${p?.needsCheck === 1 ? "" : "s"}`,
      done: scripts > 0 && !p?.needsCheck,
      optional: true,
    },
    {
      label: "Review and approve marks",
      why: "Check the marks and evidence, change what you disagree with, approve.",
      to: `${base}/review`,
      action: "Review marks",
      done: scripts > 0 && (p?.approved ?? 0) === scripts,
    },
    {
      label: "Download the results",
      why: "Excel award list or CSV for your records.",
      to: `${base}/results`,
      action: "Open results",
      done: exam.status === "finalised",
    },
  ];
}

const KEY = "fairmark.checklist.open";

/** "What do I do next?" for one exam, always visible at the top of the exam pages. */
export function ExamChecklist({ examId, exam, questions }: { examId: string; exam: Exam; questions: Question[] }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(KEY) !== "closed";
    } catch {
      return true;
    }
  });
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(KEY, open ? "closed" : "open");
    } catch {
      /* ignore */
    }
  };
  // Steps that only sometimes apply appear only while there is something to do.
  const hasPapers = (exam.progress?.scripts ?? 0) > 0;
  const shown = checklistSteps(examId, exam, questions).filter((s) => !s.optional || (hasPapers && !s.done));
  const next = shown.find((s) => !s.done);
  const doneCount = shown.filter((s) => s.done).length;

  return (
    <section className="mb-7 rounded-[14px] border border-line bg-surface" aria-label="Exam checklist">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
        <div className="min-w-0 flex-1">
          {next ? (
            <>
              <p className="text-sm text-muted">
                Next step · {doneCount} of {shown.length} done
              </p>
              <p className="font-semibold text-ink">{next.label}</p>
              <p className="text-sm text-muted">{next.why}</p>
            </>
          ) : (
            <>
              <p className="font-semibold text-ok">All done</p>
              <p className="text-sm text-muted">Every paper is approved and the results are final.</p>
            </>
          )}
        </div>
        {next && (
          <Link to={next.to} className="btn-primary">
            {next.action}
          </Link>
        )}
        <button className="btn-ghost btn-sm" onClick={toggle} aria-expanded={open}>
          {open ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
          {open ? "Hide steps" : "All steps"}
        </button>
      </div>
      {open && (
        <ol className="grid gap-px border-t border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {shown.map((s, i) => {
            const isNext = s === next;
            return (
              <li key={s.label} className={`bg-surface px-4 py-3 ${isNext ? "bg-primary-soft/60" : ""}`}>
                <Link to={s.to} className="flex items-start gap-3 rounded-md">
                  <span
                    className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${
                      s.done ? "bg-ok text-white" : isNext ? "bg-primary text-white" : "bg-line text-muted"
                    }`}
                  >
                    {s.done ? <Check className="h-3.5 w-3.5" aria-label="Done" /> : i + 1}
                  </span>
                  <span className={`text-sm ${s.done ? "text-muted" : "font-medium text-text"}`}>{s.label}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
