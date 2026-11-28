import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleDashed, FileQuestion, Lock, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";

import { Dialog } from "../../../components/Dialog";
import { useToast } from "../../../components/Toast";
import { Empty, ErrorNote, Loading } from "../../../components/ui";
import { api } from "../../../lib/api";
import type { Question } from "../../../lib/types";
import { useExam, useExamId } from "./useExam";

function RubricState({ q }: { q: Question }) {
  if (!q.rubric) return <span className="flex items-center gap-1.5 text-sm text-faint"><CircleDashed className="h-4 w-4" /> No rubric yet</span>;
  return q.rubric.locked ? (
    <span className="flex items-center gap-1.5 text-sm font-medium text-ok">
      <Lock className="h-4 w-4" /> Rubric v{q.rubric.version} locked · {q.rubric.points} points
    </span>
  ) : (
    <span className="flex items-center gap-1.5 text-sm font-medium text-warn">
      <CircleDashed className="h-4 w-4" /> Draft v{q.rubric.version} · not locked
    </span>
  );
}

export function Questions() {
  const examId = useExamId();
  const exam = useExam();
  const client = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const questions = exam.data?.questions ?? [];
  const nextNumber = questions.length ? Math.max(...questions.map((q) => q.number)) + 1 : 1;
  const hasScripts = (exam.data?.exam.progress?.scripts ?? 0) > 0;

  const add = useMutation({
    mutationFn: (form: FormData) =>
      api.post(`/exams/${examId}/questions`, {
        number: Number(form.get("number")),
        text: form.get("text"),
        modelAnswer: form.get("modelAnswer"),
        maxMarks: Number(form.get("maxMarks")),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["exam", examId] });
      setAdding(false);
      toast("Question added. Next: draft its rubric.");
    },
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    add.mutate(new FormData(e.currentTarget));
  };

  if (!exam.data) return <Loading />;
  const locked = questions.filter((q) => q.rubric?.locked).length;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[62ch] text-muted">
          {questions.length === 0
            ? "Add each question with your model answer and its marks."
            : locked === questions.length
              ? "All rubrics are locked. Every script will be marked against exactly these versions."
              : `Lock every rubric before marking: ${locked} of ${questions.length} locked.`}
        </p>
        {!hasScripts && (
          <button className="btn-primary" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" aria-hidden /> Add question
          </button>
        )}
      </div>

      {questions.length === 0 ? (
        <Empty
          icon={<FileQuestion className="h-8 w-8" />}
          title="No questions yet"
          action={
            <button className="btn-primary" onClick={() => setAdding(true)}>
              Add the first question
            </button>
          }
        >
          Your model answer is the starting point: the AI breaks it into concepts with marks, and you lock the result.
        </Empty>
      ) : (
        <ol className="space-y-3">
          {questions.map((q) => (
            <li key={q._id} className="panel flex flex-col gap-4 p-5 md:flex-row md:items-start">
              <span className="w-12 shrink-0 font-display text-3xl font-bold text-line-strong tabular-nums">Q{q.number}</span>
              <div className="min-w-0 flex-1">
                <p className="leading-relaxed text-text">{q.text}</p>
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
                  <span className="text-sm font-semibold text-ink">{q.maxMarks} marks</span>
                  <RubricState q={q} />
                </div>
              </div>
              <Link to={`${q._id}/rubric`} className={q.rubric?.locked ? "btn-quiet" : "btn-primary"}>
                {q.rubric?.locked ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" aria-hidden /> View rubric
                  </>
                ) : q.rubric ? (
                  "Finish rubric"
                ) : (
                  "Build rubric"
                )}
              </Link>
            </li>
          ))}
        </ol>
      )}

      <Dialog open={adding} onClose={() => setAdding(false)} title="Add a question" wide>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:w-1/2">
            <div>
              <label className="label" htmlFor="number">
                Number
              </label>
              <input id="number" name="number" type="number" min={1} defaultValue={nextNumber} className="field" required />
            </div>
            <div>
              <label className="label" htmlFor="maxMarks">
                Marks
              </label>
              <input id="maxMarks" name="maxMarks" type="number" min={0.5} step={0.5} defaultValue={5} className="field" required />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="text">
              Question
            </label>
            <textarea id="text" name="text" rows={3} className="field" required minLength={3} />
          </div>
          <div>
            <label className="label" htmlFor="modelAnswer">
              Your model answer
            </label>
            <textarea id="modelAnswer" name="modelAnswer" rows={7} className="field font-reading" required minLength={3} />
            <p className="mt-1 text-xs text-faint">Write the answer you'd give full marks to. Students can still earn marks with different wording.</p>
          </div>
          <ErrorNote error={add.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-quiet" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button className="btn-primary" disabled={add.isPending}>
              Add question
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
