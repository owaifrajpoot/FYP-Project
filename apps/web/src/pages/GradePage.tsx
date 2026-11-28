import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";

import { ErrorNote, PageTitle, PointStatusBadge, RedMark } from "../components/ui";
import { api } from "../lib/api";
import { highlightEvidence } from "../lib/highlight";
import type { Exam, Grade, PointResult, Question, Rubric } from "../lib/types";

export function GradePage() {
  const { examId, questionId } = useParams() as { examId: string; questionId: string };
  const client = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);

  const exam = useQuery({
    queryKey: ["exam", examId],
    queryFn: () => api.get<{ exam: Exam; questions: Question[] }>(`/exams/${examId}`),
  });
  const question = exam.data?.questions.find((q) => q._id === questionId);
  const rubric = useQuery({
    queryKey: ["rubric", questionId],
    queryFn: () => api.get<{ rubric: Rubric | null }>(`/questions/${questionId}/rubric`),
  });
  const grades = useQuery({
    queryKey: ["grades", questionId],
    queryFn: () => api.get<{ grades: Grade[] }>(`/questions/${questionId}/grades`),
  });

  const grade = useMutation({
    mutationFn: (form: FormData) =>
      api.post<{ grade: Grade }>(`/questions/${questionId}/grades`, Object.fromEntries(form)),
    onSuccess: ({ grade }) => {
      void client.invalidateQueries({ queryKey: ["grades", questionId] });
      setSelected(grade._id);
      setFormKey((k) => k + 1);
    },
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    grade.mutate(new FormData(e.currentTarget));
  };

  const list = grades.data?.grades ?? [];
  const toReview = list.filter((g) => g.needsReview && g.status !== "approved").length;

  if (exam.error) return <ErrorNote error={exam.error} />;
  if (!question) return <p className="text-ink-faint">Loading…</p>;

  return (
    <>
      <PageTitle back={<Link to={`/exams/${examId}`} className="hover:underline">{exam.data?.exam.title}</Link>}>
        Question {question.number}: grading
      </PageTitle>

      <div className="grid gap-8 lg:grid-cols-[20rem_1fr]">
        <aside className="space-y-6">
          <form key={formKey} onSubmit={onSubmit} className="space-y-3 rounded-md border border-rule bg-sheet p-5">
            <h2 className="font-semibold">Mark an answer</h2>
            <p className="text-xs text-ink-faint">
              Type or paste a student's answer. Scanned scripts arrive in the next iteration.
            </p>
            <div>
              <label className="label" htmlFor="studentLabel">Student</label>
              <input id="studentLabel" name="studentLabel" className="field" required placeholder="Name or roll number" />
            </div>
            <div>
              <label className="label" htmlFor="transcript">Answer</label>
              <textarea id="transcript" name="transcript" rows={8} className="field font-reading" />
            </div>
            <ErrorNote error={grade.error} />
            <button className="btn w-full" disabled={grade.isPending}>
              {grade.isPending ? "Marking… (3 passes)" : "Mark answer"}
            </button>
          </form>

          <div>
            <h2 className="mb-2 font-semibold">
              Answers {list.length > 0 && <span className="font-normal text-ink-soft">· {toReview} need review</span>}
            </h2>
            <ErrorNote error={grades.error} />
            <ul className="divide-y divide-rule border-y border-rule">
              {list.map((g) => (
                <li key={g._id}>
                  <button
                    onClick={() => setSelected(g._id)}
                    className={`flex w-full items-center justify-between gap-3 px-2 py-3 text-left hover:bg-sheet ${
                      selected === g._id ? "bg-sheet" : ""
                    }`}
                  >
                    <span>
                      <span className="block font-medium">{g.studentLabel}</span>
                      <span className={`text-xs ${g.status === "approved" ? "text-verified" : g.needsReview ? "text-caution" : "text-ink-faint"}`}>
                        {g.status === "approved" ? "Approved" : g.needsReview ? "Needs review" : "Confident"}
                      </span>
                    </span>
                    <RedMark value={g.finalTotal ?? g.aiTotal} max={g.maxMarks} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        <section>
          {selected ? (
            <GradeReview gradeId={selected} rubric={rubric.data?.rubric ?? null} questionId={questionId} />
          ) : (
            <p className="text-ink-soft">Mark an answer, or pick one from the list to review it.</p>
          )}
        </section>
      </div>
    </>
  );
}

function GradeReview({ gradeId, rubric, questionId }: { gradeId: string; rubric: Rubric | null; questionId: string }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["grade", gradeId],
    queryFn: () => api.get<{ grade: Grade; effectiveMarks: Record<string, number> }>(`/grades/${gradeId}`),
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["grade", gradeId] });
    void client.invalidateQueries({ queryKey: ["grades", questionId] });
  };
  const approve = useMutation({ mutationFn: () => api.post(`/grades/${gradeId}/approve`), onSuccess: refresh });

  if (query.error) return <ErrorNote error={query.error} />;
  if (!query.data) return <p className="text-ink-faint">Loading…</p>;
  const { grade, effectiveMarks } = query.data;
  const result = grade.aiResult;
  const total = Object.values(effectiveMarks).reduce((s, m) => s + m, 0);
  const approved = grade.status === "approved";
  const segments = highlightEvidence(
    grade.transcript,
    result.points.filter((p) => p.marks > 0).map((p) => ({ pointId: p.point_id, quote: p.evidence })),
  );
  const describe = (id: string) => rubric?.points.find((p) => p.id === id)?.description ?? id;

  return (
    <article className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">{grade.studentLabel}</h2>
          <p className="text-sm text-ink-soft">
            Rubric v{grade.rubricVersion} · {result.model} · confidence {Math.round(result.confidence * 100)}%
          </p>
        </div>
        <RedMark value={total} max={grade.maxMarks} size="lg" />
      </header>

      {result.flags.map((f) => (
        <p key={f.code} className="rounded-md border border-caution/40 bg-caution-soft px-3 py-2 text-sm text-caution">
          {f.message}
        </p>
      ))}

      <div>
        <h3 className="label">Student's answer (highlighted words are the evidence for the marks)</h3>
        <div className="answer-sheet whitespace-pre-wrap">
          {segments.map((s, i) =>
            s.points.length ? (
              <mark key={i} className="rounded-sm bg-highlight px-0.5 text-ink" title={s.points.join(", ")}>
                {s.text}
              </mark>
            ) : (
              <span key={i}>{s.text}</span>
            ),
          )}
        </div>
      </div>

      <ol className="space-y-3">
        {result.points.map((p) => (
          <PointRow
            key={p.point_id}
            point={p}
            description={describe(p.point_id)}
            current={effectiveMarks[p.point_id] ?? p.marks}
            gradeId={gradeId}
            disabled={approved}
            onSaved={refresh}
          />
        ))}
      </ol>

      <footer className="flex items-center justify-between gap-4 border-t border-rule pt-4">
        <p className="text-sm text-ink-soft">
          {approved
            ? `Approved. Final mark ${grade.finalTotal} of ${grade.maxMarks}.`
            : grade.overrides.length
              ? `${grade.overrides.length} change${grade.overrides.length > 1 ? "s" : ""} by you. AI gave ${grade.aiTotal}.`
              : "Check each point, change any mark you disagree with, then approve."}
        </p>
        {!approved && (
          <button className="btn-marking" disabled={approve.isPending} onClick={() => approve.mutate()}>
            Approve {total} / {grade.maxMarks}
          </button>
        )}
      </footer>
      <ErrorNote error={approve.error} />
    </article>
  );
}

function PointRow(props: {
  point: PointResult;
  description: string;
  current: number;
  gradeId: string;
  disabled: boolean;
  onSaved: () => void;
}) {
  const { point, description, current, gradeId, disabled, onSaved } = props;
  const [editing, setEditing] = useState(false);
  const override = useMutation({
    mutationFn: (form: FormData) =>
      api.post(`/grades/${gradeId}/overrides`, {
        pointId: point.point_id,
        marks: Number(form.get("marks")),
        reason: form.get("reason") || undefined,
      }),
    onSuccess: () => {
      setEditing(false);
      onSaved();
    },
  });
  const changed = current !== point.marks;

  return (
    <li className="rounded-md border border-rule bg-sheet p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-ink-soft">{point.point_id}</span>
            <PointStatusBadge status={point.status} />
            {point.marks > 0 && !point.evidence_verified && (
              <span className="text-xs font-semibold text-marking">Evidence not found in answer</span>
            )}
          </div>
          <p className="font-medium">{description}</p>
          <p className="text-sm text-ink-soft">{point.reason}</p>
          <p className="text-xs text-ink-faint">
            Passes gave {point.pass_marks.join(", ") || "nothing"} · confidence {Math.round(point.confidence * 100)}%
          </p>
          {point.flags.map((f) => (
            <p key={f.code} className={`text-xs ${f.needs_review ? "text-caution" : "text-ink-faint"}`}>{f.message}</p>
          ))}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <RedMark value={current} max={point.max_marks} />
          {changed && <span className="text-xs text-ink-faint line-through">AI {point.marks}</span>}
          {!disabled && !editing && (
            <button className="text-xs font-semibold text-ink underline underline-offset-4" onClick={() => setEditing(true)}>
              Change mark
            </button>
          )}
        </div>
      </div>
      {editing && (
        <form
          className="mt-3 flex flex-wrap items-end gap-3 border-t border-rule pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            override.mutate(new FormData(e.currentTarget));
          }}
        >
          <label className="text-sm">
            Your mark
            <input name="marks" type="number" min={0} max={point.max_marks} step={0.5} defaultValue={current} className="field mt-1 w-24" required />
          </label>
          <label className="min-w-48 flex-1 text-sm">
            Reason (kept in the audit log)
            <input name="reason" className="field mt-1" />
          </label>
          <button className="btn-marking" disabled={override.isPending}>Save mark</button>
          <button type="button" className="btn-quiet" onClick={() => setEditing(false)}>Cancel</button>
          <div className="w-full"><ErrorNote error={override.error} /></div>
        </form>
      )}
    </li>
  );
}
