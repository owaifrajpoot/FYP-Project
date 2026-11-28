import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { Dialog } from "../../../components/Dialog";
import { useToast } from "../../../components/Toast";
import { ErrorNote, Loading, Pill, Spinner } from "../../../components/ui";
import { api, ApiError } from "../../../lib/api";
import type { Issue, PointType, Rubric, RubricPoint } from "../../../lib/types";
import { useExam, useExamId } from "./useExam";

const TYPES: { value: PointType; label: string; help: string }[] = [
  { value: "required", label: "Required concept", help: "A specific idea the answer must contain." },
  { value: "any_valid_example", label: "Any valid example", help: "Any correct example earns the marks, not only yours." },
  { value: "reasonable_argument", label: "Reasonable argument", help: "Any sound, relevant argument earns the marks." },
  { value: "numeric", label: "Numeric answer", help: "A final value, checked by code against your tolerance." },
];

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

export function RubricEditor() {
  const examId = useExamId();
  const { questionId } = useParams() as { questionId: string };
  const exam = useExam();
  const client = useQueryClient();
  const toast = useToast();
  const question = exam.data?.questions.find((q) => q._id === questionId);
  const query = useQuery({
    queryKey: ["rubric", questionId],
    queryFn: () => api.get<{ rubric: Rubric | null; versions: { version: number; locked: boolean }[] }>(`/questions/${questionId}/rubric`),
  });
  const rubric = query.data?.rubric ?? null;

  const [points, setPoints] = useState<RubricPoint[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [editingLocked, setEditingLocked] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [confirmLock, setConfirmLock] = useState(false);

  useEffect(() => {
    if (!rubric) return;
    setGeneration((g) => g + 1);
    setPoints(rubric.points);
    setIssues(rubric.issues ?? []);
    setDirty(false);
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
      toast("Rubric drafted. Check each point, then lock it.");
    },
  });
  const save = useMutation({
    mutationFn: () => api.put<{ rubric: Rubric; issues: Issue[]; valid: boolean }>(`/questions/${questionId}/rubric`, { points }),
    onSuccess: (data) => {
      setEditingLocked(false);
      refresh();
      toast(data.valid ? "Rubric saved" : "Saved, but fix the errors before locking", data.valid ? "ok" : "error");
    },
  });
  const lock = useMutation({
    mutationFn: () => api.post<{ rubric: Rubric }>(`/questions/${questionId}/rubric/lock`),
    onSuccess: () => {
      setConfirmLock(false);
      refresh();
      toast("Rubric locked. Every answer to this question will be marked against it.");
    },
    onError: (error) => {
      setConfirmLock(false);
      const details = error instanceof ApiError ? (error.details as { issues?: Issue[] } | undefined) : undefined;
      if (details?.issues) setIssues(details.issues);
    },
  });

  if (exam.error || query.error) return <ErrorNote error={exam.error ?? query.error} />;
  if (!question || query.isLoading) return <Loading />;

  const locked = Boolean(rubric?.locked) && !editingLocked;
  const total = points.reduce((s, p) => s + (Number(p.marks) || 0), 0);
  const errors = issues.filter((i) => i.severity === "error");
  const update = (index: number, patch: Partial<RubricPoint>) => {
    setPoints((ps) => ps.map((p, i) => (i === index ? { ...p, ...patch } : p)));
    setDirty(true);
  };
  const addPoint = () => {
    const used = new Set(points.map((p) => p.id));
    let n = points.length + 1;
    while (used.has(`Q${question.number}-P${n}`)) n++;
    setPoints((ps) => [
      ...ps,
      { id: `Q${question.number}-P${n}`, description: "", type: "required", marks: 1, allow_partial: true,
        acceptable_variants: [], misconceptions: [], expected_value: null, tolerance: null, unit: null },
    ]);
    setDirty(true);
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[340px_1fr]">
      <aside className="space-y-5 lg:sticky lg:top-8 lg:self-start">
        <Link to={`/exams/${examId}/questions`} className="text-sm text-muted hover:underline">
          All questions
        </Link>
        <div>
          <h2 className="text-2xl font-bold text-ink">Question {question.number}</h2>
          <p className="mt-2 leading-relaxed">{question.text}</p>
          <p className="mt-2 text-sm font-semibold text-ink">{question.maxMarks} marks</p>
        </div>
        <div>
          <p className="label">Your model answer</p>
          <div className="answer-sheet whitespace-pre-wrap">{question.modelAnswer}</div>
        </div>
        {!locked && (
          <button
            className={points.length ? "btn-quiet w-full" : "btn-primary w-full"}
            disabled={draft.isPending}
            onClick={() => {
              if (points.length && !window.confirm("Replace the current points with a new AI draft?")) return;
              draft.mutate();
            }}
          >
            {draft.isPending ? <Spinner /> : <Sparkles className="h-4 w-4" aria-hidden />}
            {draft.isPending ? "Drafting…" : points.length ? "Redraft with AI" : "Draft the rubric with AI"}
          </button>
        )}
        <ErrorNote error={draft.error} />
      </aside>

      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            {rubric ? <Pill tone={rubric.locked && !editingLocked ? "ok" : "warn"}>{rubric.locked && !editingLocked ? `Version ${rubric.version} · locked` : editingLocked ? `Editing as version ${rubric.version + 1}` : `Version ${rubric.version} · draft`}</Pill> : <span>No rubric yet</span>}
            {rubric?.draftedBy?.model && <span>drafted by {rubric.draftedBy.model}</span>}
          </div>
          <p className={`font-display text-lg font-bold tabular-nums ${total === question.maxMarks ? "text-ok" : "text-mark"}`}>
            {total} / {question.maxMarks} marks
          </p>
        </div>

        {locked && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ok-soft px-4 py-3 text-sm text-ok">
            <span className="flex items-center gap-2">
              <Lock className="h-4 w-4" aria-hidden /> Locked: every answer is marked against exactly this version.
            </span>
            <button className="font-semibold underline underline-offset-4" onClick={() => setEditingLocked(true)}>
              Edit as version {rubric!.version + 1}
            </button>
          </div>
        )}

        {issues.length > 0 && (
          <ul className="mb-5 space-y-1.5">
            {issues.map((issue, i) => (
              <li key={i} className={`rounded-lg px-3 py-2 text-sm ${issue.severity === "error" ? "bg-mark-soft text-mark" : "bg-warn-soft text-warn"}`}>
                <strong>{issue.severity === "error" ? "Fix: " : "Check: "}</strong>
                {issue.message}
              </li>
            ))}
          </ul>
        )}

        {points.length === 0 && !locked && (
          <div className="rounded-[14px] border border-dashed border-line-strong p-8 text-center text-muted">
            Draft the rubric with AI, or add the points yourself.
          </div>
        )}

        <ol className="space-y-3">
          {points.map((p, i) => (
            <li key={`${generation}-${p.id}`} className="panel p-5">
              <fieldset disabled={locked} className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="rounded-md bg-paper px-2 py-1 font-mono text-xs font-semibold text-muted">{p.id}</span>
                  <select className="field w-auto" value={p.type} onChange={(e) => update(i, { type: e.target.value as PointType })} aria-label="Point type">
                    {TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <label className="ml-auto flex items-center gap-2 text-sm text-muted">
                    Marks
                    <input type="number" min={0.5} step={0.5} className="field w-20" value={p.marks} onChange={(e) => update(i, { marks: Number(e.target.value) })} />
                  </label>
                  {!locked && (
                    <button
                      type="button"
                      className="btn-ghost px-2 text-faint hover:text-mark"
                      onClick={() => {
                        setPoints((ps) => ps.filter((_, j) => j !== i));
                        setDirty(true);
                      }}
                      aria-label={`Remove ${p.id}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
                <textarea
                  className="field text-[15px]"
                  rows={2}
                  value={p.description}
                  placeholder="The concept, in one clear sentence"
                  onChange={(e) => update(i, { description: e.target.value })}
                  aria-label="Concept"
                />
                <p className="text-xs text-faint">{TYPES.find((t) => t.value === p.type)?.help}</p>
                {p.type === "numeric" ? (
                  <div className="grid grid-cols-3 gap-3">
                    <label className="text-sm text-muted">
                      Expected value
                      <input type="number" className="field mt-1" value={p.expected_value ?? ""} onChange={(e) => update(i, { expected_value: e.target.value === "" ? null : Number(e.target.value) })} />
                    </label>
                    <label className="text-sm text-muted">
                      Tolerance ±
                      <input type="number" min={0} className="field mt-1" value={p.tolerance ?? ""} onChange={(e) => update(i, { tolerance: e.target.value === "" ? null : Number(e.target.value) })} />
                    </label>
                    <label className="text-sm text-muted">
                      Unit
                      <input className="field mt-1" value={p.unit ?? ""} onChange={(e) => update(i, { unit: e.target.value || null })} />
                    </label>
                  </div>
                ) : locked && !p.acceptable_variants.length && !p.misconceptions.length ? null : (
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="text-sm text-muted">
                      Other correct ways to say it (one per line)
                      <textarea className="field mt-1" rows={2} defaultValue={p.acceptable_variants.join("\n")} onBlur={(e) => update(i, { acceptable_variants: lines(e.target.value) })} />
                    </label>
                    <label className="text-sm text-muted">
                      Wrong statements that sound similar (one per line)
                      <textarea className="field mt-1" rows={2} defaultValue={p.misconceptions.join("\n")} onBlur={(e) => update(i, { misconceptions: lines(e.target.value) })} />
                    </label>
                  </div>
                )}
                <label className="flex items-center gap-2 text-sm text-muted">
                  <input type="checkbox" className="h-4 w-4 accent-primary" checked={p.allow_partial} onChange={(e) => update(i, { allow_partial: e.target.checked })} />
                  Allow partial marks
                </label>
              </fieldset>
            </li>
          ))}
        </ol>

        {!locked && (
          <div className="sticky bottom-0 mt-5 flex flex-wrap items-center gap-2 border-t border-line bg-paper/95 py-4 backdrop-blur">
            <button className="btn-quiet" onClick={addPoint}>
              <Plus className="h-4 w-4" aria-hidden /> Add point
            </button>
            <button className="btn-quiet" disabled={!points.length || save.isPending} onClick={() => save.mutate()}>
              {save.isPending && <Spinner />} Save
            </button>
            <button
              className="btn-ink ml-auto"
              disabled={dirty || !rubric || rubric.locked || errors.length > 0 || lock.isPending}
              title={dirty ? "Save your changes first" : undefined}
              onClick={() => setConfirmLock(true)}
            >
              <Lock className="h-4 w-4" aria-hidden /> Lock rubric
            </button>
            <ErrorNote error={save.error ?? lock.error} className="w-full" />
          </div>
        )}
      </section>

      <Dialog open={confirmLock} onClose={() => setConfirmLock(false)} title="Lock this rubric?">
        <p className="text-muted">
          Every answer to question {question.number} will be marked against exactly this version. You can still make changes later,
          as a new version.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-quiet" onClick={() => setConfirmLock(false)}>
            Cancel
          </button>
          <button className="btn-ink" onClick={() => lock.mutate()} disabled={lock.isPending}>
            {lock.isPending && <Spinner />} Lock rubric
          </button>
        </div>
      </Dialog>
    </div>
  );
}
