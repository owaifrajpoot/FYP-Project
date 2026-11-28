import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { ErrorNote, PageTitle } from "../components/ui";
import { api, ApiError } from "../lib/api";
import type { Exam, Issue, PointType, Question, Rubric, RubricPoint } from "../lib/types";

const TYPES: { value: PointType; label: string; help: string }[] = [
  { value: "required", label: "Required concept", help: "A specific idea the answer must contain." },
  { value: "any_valid_example", label: "Any valid example", help: "Any correct example earns the marks." },
  { value: "reasonable_argument", label: "Reasonable argument", help: "Any sound, relevant argument earns the marks." },
  { value: "numeric", label: "Numeric answer", help: "A final value, checked in code against your tolerance." },
];

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

export function RubricPage() {
  const { examId, questionId } = useParams() as { examId: string; questionId: string };
  const client = useQueryClient();
  const exam = useQuery({
    queryKey: ["exam", examId],
    queryFn: () => api.get<{ exam: Exam; questions: Question[] }>(`/exams/${examId}`),
  });
  const question = exam.data?.questions.find((q) => q._id === questionId);
  const rubricQuery = useQuery({
    queryKey: ["rubric", questionId],
    queryFn: () => api.get<{ rubric: Rubric | null }>(`/questions/${questionId}/rubric`),
  });
  const rubric = rubricQuery.data?.rubric ?? null;

  const [points, setPoints] = useState<RubricPoint[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [editingLocked, setEditingLocked] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Bumped whenever a rubric loads, so the uncontrolled list fields reset with new content.
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    if (rubric) {
      setGeneration((g) => g + 1);
      setPoints(rubric.points);
      setIssues(rubric.issues ?? []);
      setDirty(false);
    }
  }, [rubric]);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["rubric", questionId] });
    void client.invalidateQueries({ queryKey: ["exam", examId] });
  };

  const draft = useMutation({
    mutationFn: () => api.post<{ rubric: Rubric; issues: Issue[] }>(`/questions/${questionId}/rubric/draft`),
    onSuccess: () => {
      setEditingLocked(false);
      refresh();
    },
  });
  const save = useMutation({
    mutationFn: () => api.put<{ rubric: Rubric; issues: Issue[] }>(`/questions/${questionId}/rubric`, { points }),
    onSuccess: () => {
      setEditingLocked(false);
      refresh();
    },
  });
  const lock = useMutation({
    mutationFn: () => api.post<{ rubric: Rubric }>(`/questions/${questionId}/rubric/lock`),
    onSuccess: refresh,
    onError: (error) => {
      const details = error instanceof ApiError ? (error.details as { issues?: Issue[] } | undefined) : undefined;
      if (details?.issues) setIssues(details.issues);
    },
  });

  const locked = Boolean(rubric?.locked) && !editingLocked;
  const total = points.reduce((sum, p) => sum + (Number(p.marks) || 0), 0);
  const errors = issues.filter((i) => i.severity === "error");

  const update = (index: number, patch: Partial<RubricPoint>) => {
    setPoints((ps) => ps.map((p, i) => (i === index ? { ...p, ...patch } : p)));
    setDirty(true);
  };
  const addPoint = () => {
    const prefix = question ? `Q${question.number}` : "Q";
    const used = new Set(points.map((p) => p.id));
    let n = points.length + 1;
    while (used.has(`${prefix}-P${n}`)) n++;
    setPoints((ps) => [
      ...ps,
      { id: `${prefix}-P${n}`, description: "", type: "required", marks: 1, allow_partial: true,
        acceptable_variants: [], misconceptions: [], expected_value: null, tolerance: null, unit: null },
    ]);
    setDirty(true);
  };

  if (exam.error || rubricQuery.error) return <ErrorNote error={exam.error ?? rubricQuery.error} />;
  if (!question || rubricQuery.isLoading) return <p className="text-ink-faint">Loading…</p>;

  return (
    <>
      <PageTitle back={<Link to={`/exams/${examId}`} className="hover:underline">{exam.data?.exam.title}</Link>}>
        Rubric for question {question.number}
      </PageTitle>

      <div className="grid gap-10 lg:grid-cols-[22rem_1fr]">
        <aside className="space-y-5">
          <div>
            <h2 className="label">Question · {question.maxMarks} marks</h2>
            <p className="whitespace-pre-wrap">{question.text}</p>
          </div>
          <div>
            <h2 className="label">Your model answer</h2>
            <div className="answer-sheet whitespace-pre-wrap">{question.modelAnswer}</div>
          </div>
          {!locked && (
            <button
              className="btn-quiet w-full"
              disabled={draft.isPending}
              onClick={() => {
                if (points.length && !window.confirm("Replace the current points with a new AI draft?")) return;
                draft.mutate();
              }}
            >
              {draft.isPending ? "Drafting…" : points.length ? "Redraft with AI" : "Draft rubric with AI"}
            </button>
          )}
          <ErrorNote error={draft.error} />
        </aside>

        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-soft">
              {rubric ? `Version ${rubric.version}` : "No rubric yet"}
              {rubric?.locked && !editingLocked && ` · locked ${new Date(rubric.lockedAt!).toLocaleString()}`}
              {rubric?.draftedBy?.model && ` · drafted by ${rubric.draftedBy.model}`}
            </p>
            <p className={`text-sm font-semibold ${total === question.maxMarks ? "text-verified" : "text-marking"}`}>
              Points total {total} of {question.maxMarks}
            </p>
          </div>

          {locked && (
            <div className="mb-4 rounded-md border border-verified/40 bg-verified-soft p-4 text-sm text-verified">
              This rubric is locked: every answer is marked against exactly this version.
              <button className="ml-2 font-semibold underline underline-offset-4" onClick={() => setEditingLocked(true)}>
                Edit as version {rubric!.version + 1}
              </button>
            </div>
          )}

          {issues.length > 0 && (
            <ul className="mb-4 space-y-1">
              {issues.map((issue, i) => (
                <li key={i} className={`text-sm ${issue.severity === "error" ? "text-marking" : "text-caution"}`}>
                  {issue.severity === "error" ? "Fix: " : "Check: "}
                  {issue.message}
                </li>
              ))}
            </ul>
          )}

          {points.length === 0 && !locked && (
            <p className="mb-4 text-ink-soft">Draft the rubric with AI, or add points yourself.</p>
          )}

          <ol className="space-y-4">
            {points.map((p, i) => (
              <li key={`${generation}-${p.id}`} className="rounded-md border border-rule bg-sheet p-4">
                <fieldset disabled={locked} className="space-y-3">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold text-ink-soft">{p.id}</span>
                    <select
                      className="field w-auto"
                      value={p.type}
                      onChange={(e) => update(i, { type: e.target.value as PointType })}
                      aria-label="Point type"
                    >
                      {TYPES.map((t) => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                    <label className="ml-auto flex items-center gap-2 text-sm">
                      Marks
                      <input
                        type="number" min={0.5} step={0.5} className="field w-20"
                        value={p.marks}
                        onChange={(e) => update(i, { marks: Number(e.target.value) })}
                      />
                    </label>
                    {!locked && (
                      <button
                        type="button" className="text-sm text-ink-faint hover:text-marking"
                        onClick={() => { setPoints((ps) => ps.filter((_, j) => j !== i)); setDirty(true); }}
                        aria-label={`Remove ${p.id}`}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-ink-faint">{TYPES.find((t) => t.value === p.type)?.help}</p>
                  <textarea
                    className="field" rows={2} value={p.description} placeholder="The concept, in one clear sentence"
                    onChange={(e) => update(i, { description: e.target.value })} aria-label="Description"
                  />
                  {p.type === "numeric" ? (
                    <div className="grid grid-cols-3 gap-3">
                      <label className="text-sm">Expected value
                        <input type="number" className="field mt-1" value={p.expected_value ?? ""}
                          onChange={(e) => update(i, { expected_value: e.target.value === "" ? null : Number(e.target.value) })} />
                      </label>
                      <label className="text-sm">Tolerance ±
                        <input type="number" min={0} className="field mt-1" value={p.tolerance ?? ""}
                          onChange={(e) => update(i, { tolerance: e.target.value === "" ? null : Number(e.target.value) })} />
                      </label>
                      <label className="text-sm">Unit
                        <input className="field mt-1" value={p.unit ?? ""}
                          onChange={(e) => update(i, { unit: e.target.value || null })} />
                      </label>
                    </div>
                  ) : locked && !p.acceptable_variants.length && !p.misconceptions.length ? null : (
                    <div className="grid gap-3 md:grid-cols-2">
                      <label className="text-sm">Other correct ways to say it (one per line)
                        <textarea className="field mt-1" rows={2} defaultValue={p.acceptable_variants.join("\n")}
                          onBlur={(e) => update(i, { acceptable_variants: lines(e.target.value) })} />
                      </label>
                      <label className="text-sm">Common wrong statements (one per line)
                        <textarea className="field mt-1" rows={2} defaultValue={p.misconceptions.join("\n")}
                          onBlur={(e) => update(i, { misconceptions: lines(e.target.value) })} />
                      </label>
                    </div>
                  )}
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={p.allow_partial}
                      onChange={(e) => update(i, { allow_partial: e.target.checked })} />
                    Allow partial marks
                  </label>
                </fieldset>
              </li>
            ))}
          </ol>

          {!locked && (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button className="btn-quiet" onClick={addPoint}>Add point</button>
              <button className="btn-quiet" disabled={!points.length || save.isPending} onClick={() => save.mutate()}>
                {save.isPending ? "Saving…" : "Save rubric"}
              </button>
              <button
                className="btn-marking ml-auto"
                disabled={dirty || !rubric || rubric.locked || errors.length > 0 || lock.isPending}
                title={dirty ? "Save your changes before locking" : undefined}
                onClick={() => {
                  if (window.confirm("Lock this rubric? Every answer will be marked against this exact version.")) lock.mutate();
                }}
              >
                Lock rubric
              </button>
            </div>
          )}
          <div className="mt-3 space-y-2">
            <ErrorNote error={save.error} />
            <ErrorNote error={lock.error} />
          </div>
        </section>
      </div>
    </>
  );
}
