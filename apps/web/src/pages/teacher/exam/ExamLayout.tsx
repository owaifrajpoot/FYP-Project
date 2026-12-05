import { useMutation } from "@tanstack/react-query";
import { MoreHorizontal, Printer, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";

import { Dialog } from "../../../components/Dialog";
import { ExamChecklist } from "../../../components/ExamChecklist";
import { useToast } from "../../../components/Toast";
import { ErrorNote, Loading, Pill } from "../../../components/ui";
import { api } from "../../../lib/api";
import { EXAM_STATUS } from "../../../lib/format";
import { useExam, useExamId } from "./useExam";

export function ExamLayout() {
  const examId = useExamId();
  const exam = useExam();
  const navigate = useNavigate();
  const toast = useToast();
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.delete(`/exams/${examId}`),
    onSuccess: () => {
      toast("Exam deleted");
      navigate("/exams");
    },
  });

  if (exam.error) return <ErrorNote error={exam.error} />;
  if (!exam.data) return <Loading />;
  const { exam: e, questions } = exam.data;
  const p = e.progress;
  const lockedAll = questions.length > 0 && questions.every((q) => q.rubric?.locked);

  const tabs = [
    { to: "questions", label: "Questions", badge: lockedAll ? "✓" : questions.length ? `${questions.filter((q) => q.rubric?.locked).length}/${questions.length}` : null },
    { to: "students", label: "Students", badge: null },
    { to: "scripts", label: "Scripts", badge: p?.needsCheck ? String(p.needsCheck) : p?.scripts ? String(p.scripts) : null, warn: Boolean(p?.needsCheck) },
    ...(p?.needsIdentity ? [{ to: "identity", label: "Who is this?", badge: String(p.needsIdentity), warn: true }] : []),
    { to: "review", label: "Review", badge: p?.graded ? String(p.graded) : null },
    { to: "consistency", label: "Fairness", badge: null },
    { to: "results", label: "Results", badge: null },
    { to: "activity", label: "Activity", badge: null },
  ];

  return (
    <>
      <div className="mb-2 text-sm text-muted">
        <Link to="/exams" className="hover:text-text hover:underline">
          Exams
        </Link>
      </div>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[28px] leading-tight font-bold text-ink">{e.title}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-sm text-muted">
            <Pill tone={EXAM_STATUS[e.status].tone}>{EXAM_STATUS[e.status].label}</Pill>
            {e.course && <span>{e.course}</span>}
            {p?.totalMarks ? <span>{p.totalMarks} marks</span> : null}
            {e.date && <span>{new Date(e.date).toLocaleDateString()}</span>}
          </div>
        </div>
        <div className="relative flex gap-2">
          <button className="btn-quiet px-2.5" onClick={() => setMenu((m) => !m)} aria-label="More actions" aria-expanded={menu}>
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {menu && (
            <div className="absolute top-11 right-0 z-20 w-60 rounded-xl border border-line bg-surface p-1 shadow-xl">
              <Link
                to={`/exams/${examId}/answer-sheets`}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-paper"
                onClick={() => setMenu(false)}
              >
                <Printer className="h-4 w-4" aria-hidden /> QR answer sheets (optional)
              </Link>
              <button
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-mark hover:bg-mark-soft"
                onClick={() => {
                  setMenu(false);
                  setConfirmDelete(true);
                }}
              >
                <Trash2 className="h-4 w-4" aria-hidden /> Delete exam
              </button>
            </div>
          )}
        </div>
      </header>

      <nav className="-mx-1 mt-6 mb-6 flex gap-1 overflow-x-auto border-b border-line" aria-label="Exam sections">
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              `-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                isActive ? "border-primary text-ink" : "border-transparent text-muted hover:text-text"
              }`
            }
          >
            {t.label}
            {t.badge && (
              <span
                className={`rounded-full px-1.5 py-px text-[11px] font-bold ${
                  t.warn ? "bg-warn-soft text-warn" : t.badge === "✓" ? "bg-ok-soft text-ok" : "bg-line text-muted"
                }`}
              >
                {t.badge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <ExamChecklist examId={examId} exam={e} questions={questions} />

      <Outlet />

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this exam?">
        <p className="text-muted">
          This permanently removes <strong className="text-text">{e.title}</strong> with its questions, rubrics, class list, scanned
          pages and marks. Exams with approved marks can't be deleted.
        </p>
        <ErrorNote error={remove.error} className="mt-4" />
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-quiet" onClick={() => setConfirmDelete(false)}>
            Cancel
          </button>
          <button className="btn-mark" onClick={() => remove.mutate()} disabled={remove.isPending}>
            Delete exam
          </button>
        </div>
      </Dialog>
    </>
  );
}

export function ExamIndexRedirect() {
  const exam = useExam();
  const navigate = useNavigate();
  if (exam.data) {
    const { questions, exam: e } = exam.data;
    const ready = questions.length > 0 && questions.every((q) => q.rubric?.locked);
    const target = !ready ? "questions" : e.progress?.scripts ? "review" : "scripts";
    queueMicrotask(() => navigate(target, { replace: true }));
  }
  return <Loading />;
}
