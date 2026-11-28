import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";

import { ErrorNote, ExamStatusText, PageTitle } from "../components/ui";
import { api } from "../lib/api";
import type { Exam, Question } from "../lib/types";

export function ExamPage() {
  const { examId } = useParams() as { examId: string };
  const client = useQueryClient();
  const exam = useQuery({
    queryKey: ["exam", examId],
    queryFn: () => api.get<{ exam: Exam; questions: Question[] }>(`/exams/${examId}`),
  });
  const questions = exam.data?.questions ?? [];
  const nextNumber = questions.length ? Math.max(...questions.map((q) => q.number)) + 1 : 1;
  const [formKey, setFormKey] = useState(0);

  const addQuestion = useMutation({
    mutationFn: (form: FormData) =>
      api.post(`/exams/${examId}/questions`, {
        number: Number(form.get("number")),
        text: form.get("text"),
        modelAnswer: form.get("modelAnswer"),
        maxMarks: Number(form.get("maxMarks")),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["exam", examId] });
      setFormKey((k) => k + 1);
    },
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    addQuestion.mutate(new FormData(e.currentTarget));
  };

  if (exam.error) return <ErrorNote error={exam.error} />;
  if (!exam.data) return <p className="text-ink-faint">Loading…</p>;

  return (
    <>
      <PageTitle back={<Link to="/" className="hover:underline">Your exams</Link>}>
        {exam.data.exam.title}
      </PageTitle>
      <p className="-mt-4 mb-8">
        <ExamStatusText status={exam.data.exam.status} />
      </p>

      <div className="grid gap-10 lg:grid-cols-[1fr_24rem]">
        <section className="space-y-4">
          {questions.length === 0 && (
            <p className="text-ink-soft">
              Add the exam's questions with your model answer for each. The AI uses them to draft the rubric.
            </p>
          )}
          {questions.map((q) => (
            <article key={q._id} className="rounded-md border border-rule bg-sheet p-5">
              <div className="flex items-start justify-between gap-4">
                <h2 className="font-semibold">
                  Question {q.number} <span className="font-normal text-ink-soft">· {q.maxMarks} marks</span>
                </h2>
                <RubricState rubric={q.rubric} />
              </div>
              <p className="mt-2 whitespace-pre-wrap">{q.text}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to={`questions/${q._id}/rubric`} className="btn-quiet">
                  {q.rubric?.locked ? "View rubric" : "Build rubric"}
                </Link>
                {q.rubric?.locked && (
                  <Link to={`questions/${q._id}/grade`} className="btn">Grade answers</Link>
                )}
              </div>
            </article>
          ))}
        </section>

        <aside>
          <form key={formKey} onSubmit={onSubmit} className="space-y-3 rounded-md border border-rule bg-sheet p-5">
            <h2 className="font-semibold">Add a question</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="number">Number</label>
                <input id="number" name="number" type="number" min={1} defaultValue={nextNumber} className="field" required />
              </div>
              <div>
                <label className="label" htmlFor="maxMarks">Marks</label>
                <input id="maxMarks" name="maxMarks" type="number" min={0.5} step={0.5} defaultValue={5} className="field" required />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="text">Question</label>
              <textarea id="text" name="text" rows={3} className="field" required minLength={3} />
            </div>
            <div>
              <label className="label" htmlFor="modelAnswer">Your model answer</label>
              <textarea id="modelAnswer" name="modelAnswer" rows={6} className="field" required minLength={3} />
            </div>
            <ErrorNote error={addQuestion.error} />
            <button className="btn w-full" disabled={addQuestion.isPending}>Add question</button>
          </form>
        </aside>
      </div>
    </>
  );
}

function RubricState({ rubric }: { rubric: Question["rubric"] }) {
  if (!rubric) return <span className="text-sm text-ink-faint">No rubric yet</span>;
  return rubric.locked ? (
    <span className="text-sm font-medium text-verified">Rubric v{rubric.version} locked</span>
  ) : (
    <span className="text-sm text-caution">Rubric v{rubric.version} draft</span>
  );
}
