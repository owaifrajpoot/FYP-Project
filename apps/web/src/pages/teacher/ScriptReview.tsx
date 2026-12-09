import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileWarning,
  Pencil,
  RotateCcw,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Dialog } from "../../components/Dialog";
import { useToast } from "../../components/Toast";
import { Confidence, ErrorNote, Loading, Pill, RedMark, Spinner } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";
import { SCRIPT_STATUS } from "../../lib/format";
import { highlightEvidence } from "../../lib/highlight";
import type { PointResult, PointStatus, RubricPoint, ScriptDetail, ScriptSummary, Student } from "../../lib/types";

type QuestionView = ScriptDetail["questions"][number];

const POINT_STATUS: Record<PointStatus, { label: string; tone: "ok" | "warn" | "neutral" | "mark" }> = {
  covered: { label: "Covered", tone: "ok" },
  partial: { label: "Partly covered", tone: "warn" },
  missing: { label: "Missing", tone: "neutral" },
  contradicted: { label: "Contradicted", tone: "mark" },
};

const DOUBT_REASON: Record<string, string> = {
  model_unsure: "AI unsure",
  readers_disagree: "two reads differ",
  number_differs: "number differs",
  illegible: "illegible",
};

// ------------------------------------------------------------------ page viewer

function PageViewer({ pages }: { pages: ScriptDetail["pages"] }) {
  const [current, setCurrent] = useState(0);
  const [variant, setVariant] = useState<"cleaned" | "original">("cleaned");
  const [zoom, setZoom] = useState(false);
  if (!pages.length) {
    return (
      <div className="panel grid h-64 place-items-center p-6 text-center text-sm text-muted">
        Typed answers: there is no scanned page for this script.
      </div>
    );
  }
  const page = pages[Math.min(current, pages.length - 1)]!;
  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div className="flex rounded-lg bg-paper p-0.5 text-xs font-semibold">
          {(["cleaned", "original"] as const).map((v) => (
            <button
              key={v}
              className={`rounded-md px-2.5 py-1 ${variant === v ? "bg-surface text-ink shadow-sm" : "text-muted"}`}
              onClick={() => setVariant(v)}
            >
              {v === "cleaned" ? "Cleaned" : "Original photo"}
            </button>
          ))}
        </div>
        <span className="text-xs text-muted">
          Page {current + 1} of {pages.length}
        </span>
        <button className="btn-ghost px-2" onClick={() => setZoom((z) => !z)} aria-label={zoom ? "Fit page" : "Zoom in"}>
          {zoom ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
        </button>
      </div>
      {!page.usable && (
        <p className="flex gap-2 bg-mark-soft px-3 py-2 text-xs text-mark">
          <FileWarning className="h-4 w-4 shrink-0" aria-hidden />
          {(page.quality.messages ?? ["This page could not be read."]).join(" ")}
        </p>
      )}
      <div className={`bg-[#e9ebf3] ${zoom ? "max-h-[78vh] overflow-auto" : ""}`}>
        <img
          key={`${page.id}-${variant}`}
          src={(variant === "original" ? page.originalUrl : page.imageUrl) ?? `/api/pages/${page.id}/image?variant=${variant}`}
          alt={`Scanned page ${current + 1}`}
          className={zoom ? "w-[180%] max-w-none" : "mx-auto max-h-[72vh] w-auto"}
        />
      </div>
      {pages.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-t border-line p-2">
          {pages.map((p, i) => (
            <button
              key={p.id}
              onClick={() => setCurrent(i)}
              className={`relative h-20 w-14 shrink-0 overflow-hidden rounded-md border-2 ${i === current ? "border-primary" : "border-transparent"}`}
              aria-label={`Show page ${i + 1}`}
            >
              <img src={p.imageUrl ?? `/api/pages/${p.id}/image`} alt="" className="h-full w-full object-cover" loading="lazy" />
              {!p.usable && <span className="absolute inset-0 grid place-items-center bg-mark/40 text-[10px] font-bold text-white">!</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ transcript

function Transcript({ q, locked, onSaved }: { q: QuestionView; locked: boolean; onSaved: () => void }) {
  const answer = q.answer!;
  const needsCheck = answer.transcriptStatus === "needs_check";
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(answer.text);
  const save = useMutation({
    mutationFn: () => api.put(`/answers/${answer._id}/transcript`, { text }),
    onSuccess: () => {
      setEditing(false);
      onSaved();
    },
  });

  const evidence = (q.grade?.aiResult.points ?? [])
    .filter((p) => p.marks > 0 && p.evidence)
    .map((p) => ({ pointId: p.point_id, quote: p.evidence }));
  const doubts = answer.uncertain.filter((u) => u.reason !== "illegible").map((u) => ({ pointId: u.reason, quote: u.text }));
  const segments = highlightEvidence(answer.text, needsCheck ? doubts : evidence);

  const reasons = [
    ...(answer.notFound ? ["No answer was found for this question"] : []),
    ...(answer.illegible ? ["Part of the answer is illegible"] : []),
    ...(answer.hasDiagram ? ["The answer includes a diagram (mark it yourself)"] : []),
    ...(answer.uncertain.filter((u) => u.reason !== "illegible").length
      ? [`${answer.uncertain.filter((u) => u.reason !== "illegible").length} word(s) the AI wasn't sure about`]
      : []),
  ];

  if (needsCheck || editing) {
    return (
      <div className="rounded-xl border border-warn/40 bg-warn-soft/60 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-warn">
          <Eye className="h-4 w-4" aria-hidden /> {editing ? "Edit the transcript" : "Check what the AI read"}
        </p>
        {!editing && reasons.length > 0 && <p className="mt-1 text-sm text-warn">{reasons.join(" · ")}</p>}
        {doubts.length > 0 && (
          <div className="answer-sheet mt-3 whitespace-pre-wrap">
            {segments.map((s, i) =>
              s.points.length ? (
                <span key={i} className="doubt" title={s.points.map((r) => DOUBT_REASON[r] ?? r).join(", ")}>
                  {s.text}
                </span>
              ) : (
                <span key={i}>{s.text}</span>
              ),
            )}
          </div>
        )}
        <label className="label mt-3" htmlFor={`t-${answer._id}`}>
          Correct it to exactly what the student wrote
        </label>
        <textarea
          id={`t-${answer._id}`}
          className="field font-reading text-[15px] leading-7"
          rows={Math.min(14, Math.max(4, Math.ceil(text.length / 70)))}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type the student's answer here (leave empty if they didn't answer)"
        />
        <ErrorNote error={save.error} className="mt-2" />
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-primary btn-sm" onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Spinner />} {text.trim() ? "Confirm and mark" : "Confirm: no answer"}
          </button>
          {editing && (
            <button className="btn-quiet btn-sm" onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
          {answer.aiText !== text && answer.aiText && (
            <button className="btn-ghost btn-sm" onClick={() => setText(answer.aiText)}>
              <Undo2 className="h-3.5 w-3.5" aria-hidden /> Restore AI reading
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-[13px] font-medium text-muted">Student's answer {evidence.length > 0 && "· highlighted words are the evidence"}</p>
        {!locked && (
          <button className="btn-ghost btn-sm" onClick={() => setEditing(true)}>
            <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
          </button>
        )}
      </div>
      <div className="answer-sheet whitespace-pre-wrap">
        {answer.text.trim() ? (
          segments.map((s, i) =>
            s.points.length ? (
              <mark key={i} className="evidence" title={`Evidence for ${s.points.join(", ")}`}>
                {s.text}
              </mark>
            ) : (
              <span key={i}>{s.text}</span>
            ),
          )
        ) : (
          <span className="text-faint italic">No answer written.</span>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ rubric points

function PointRow({
  result,
  point,
  current,
  gradeId,
  locked,
  onSaved,
}: {
  result: PointResult;
  point: RubricPoint | undefined;
  current: number;
  gradeId: string;
  locked: boolean;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [marks, setMarks] = useState(String(current));
  const [reason, setReason] = useState("");
  const override = useMutation({
    mutationFn: () => api.post(`/grades/${gradeId}/overrides`, { pointId: result.point_id, marks: Number(marks), reason: reason || undefined }),
    onSuccess: () => {
      setEditing(false);
      setReason("");
      onSaved();
    },
  });
  const status = POINT_STATUS[result.status];
  const changed = current !== result.marks;
  const reviewFlags = result.flags.filter((f) => f.needs_review);

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-semibold text-faint">{result.point_id}</span>
            <Pill tone={status.tone}>{status.label}</Pill>
            {reviewFlags.length > 0 && (
              <span className="flex items-center gap-1 text-xs font-semibold text-warn">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> Check this
              </span>
            )}
          </div>
          <p className="mt-1.5 font-medium text-text">{point?.description ?? result.point_id}</p>
          {result.evidence && result.marks > 0 && (
            <blockquote className="mt-2 border-l-2 border-highlight pl-3 font-reading text-[14px] text-muted">
              “<span className={result.evidence_verified ? "evidence" : "doubt"}>{result.evidence}</span>”
              {!result.evidence_verified && <span className="ml-1 text-xs text-mark">not found in the answer</span>}
            </blockquote>
          )}
          <p className="mt-2 text-sm text-muted">{result.reason}</p>
          {result.flags.length > 0 && (
            <ul className="mt-2 space-y-1">
              {result.flags.map((f) => (
                <li key={f.code} className={`text-xs ${f.needs_review ? "text-warn" : "text-faint"}`}>
                  {f.message}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-faint">
            <span>Three passes: {result.pass_marks.join(" · ") || "—"}</span>
            <Confidence value={result.confidence} />
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <RedMark value={current} max={result.max_marks} />
          {changed && <span className="text-xs text-faint line-through">AI gave {result.marks}</span>}
          {!locked && !editing && (
            <button className="text-xs font-semibold text-primary hover:underline" onClick={() => setEditing(true)}>
              Change mark
            </button>
          )}
        </div>
      </div>
      {editing && (
        <form
          className="mt-3 flex flex-wrap items-end gap-3 rounded-xl bg-paper p-3"
          onSubmit={(e) => {
            e.preventDefault();
            override.mutate();
          }}
        >
          <label className="text-sm text-muted">
            Your mark
            <input type="number" min={0} max={result.max_marks} step={0.5} value={marks} onChange={(e) => setMarks(e.target.value)} className="field mt-1 w-24" required autoFocus />
          </label>
          <label className="min-w-48 flex-1 text-sm text-muted">
            Reason (saved in the activity log)
            <input value={reason} onChange={(e) => setReason(e.target.value)} className="field mt-1" />
          </label>
          <button className="btn-mark btn-sm" disabled={override.isPending}>
            Save mark
          </button>
          <button type="button" className="btn-quiet btn-sm" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <ErrorNote error={override.error} className="w-full" />
        </form>
      )}
    </li>
  );
}

/** The same answer was marked again and the marks moved a lot: the teacher chooses which result counts. */
function RegradeDecision({ grade, locked, onSaved }: { grade: NonNullable<QuestionView["grade"]>; locked: boolean; onSaved: () => void }) {
  const toast = useToast();
  const decide = useMutation({
    mutationFn: (keep: "new" | "previous") => api.post(`/grades/${grade._id}/regrade-check`, { keep }),
    onSuccess: (_r, keep) => {
      toast(keep === "new" ? "Kept the new marks" : "Restored the earlier marks");
      onSaved();
    },
    onError: (e) => toast(errorMessage(e), "error"),
  });
  const check = grade.regradeCheck;
  if (!check || check.resolution !== "open") return null;
  return (
    <div className="mb-4 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm text-[#6b4300]">
      <p className="font-semibold">Marking this answer again changed the marks a lot.</p>
      <p className="mt-1">
        Same transcript and rubric: it had <strong>{check.previousTotal}</strong>, now <strong>{check.newTotal}</strong>
        {check.points.length > 0 && (
          <> ({check.points.map((p) => `${p.pointId}: ${p.before} → ${p.after}`).join(", ")})</>
        )}
        . The new result is shown below. Which one should count?
      </p>
      {!locked && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-quiet btn-sm" disabled={decide.isPending} onClick={() => decide.mutate("new")}>
            Keep the new marks ({check.newTotal})
          </button>
          <button className="btn-quiet btn-sm" disabled={decide.isPending} onClick={() => decide.mutate("previous")}>
            Restore the earlier marks ({check.previousTotal})
          </button>
        </div>
      )}
    </div>
  );
}

function QuestionCard({ q, locked, onSaved }: { q: QuestionView; locked: boolean; onSaved: () => void }) {
  const regrade = useMutation({ mutationFn: () => api.post(`/answers/${q.answer!._id}/regrade`), onSuccess: onSaved });
  const answer = q.answer;
  const grade = q.grade;
  const total = q.effectiveMarks ? Object.values(q.effectiveMarks).reduce((s, m) => s + m, 0) : null;
  return (
    <section className="panel p-5" aria-labelledby={`q-${q.id}`}>
      <header className="mb-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={`q-${q.id}`} className="text-lg font-bold text-ink">
            Question {q.number}
          </h2>
          <p className="mt-0.5 text-sm text-muted">{q.text}</p>
        </div>
        <RedMark value={total} max={q.maxMarks} />
      </header>
      {!answer ? (
        <p className="text-sm text-muted">This answer hasn't been read yet.</p>
      ) : (
        <div className="space-y-5">
          <Transcript key={`${answer._id}-${answer.transcriptStatus}-${answer.text.length}`} q={q} locked={locked} onSaved={onSaved} />
          {answer.transcriptStatus === "confirmed" && (
            <div>
              {grade && answer.gradeStatus === "graded" ? (
                <>
                  <RegradeDecision grade={grade} locked={locked} onSaved={onSaved} />
                  {grade.aiResult.flags.length > 0 && (
                    <ul className="mb-3 space-y-1.5">
                      {grade.aiResult.flags.map((f) => (
                        <li key={f.code} className="flex gap-2 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                          {f.message}
                        </li>
                      ))}
                    </ul>
                  )}
                  <ul className="divide-y divide-line">
                    {grade.aiResult.points.map((p) => (
                      <PointRow
                        key={p.point_id}
                        result={p}
                        point={q.rubricPoints.find((r) => r.id === p.point_id)}
                        current={q.effectiveMarks?.[p.point_id] ?? p.marks}
                        gradeId={grade._id}
                        locked={locked}
                        onSaved={onSaved}
                      />
                    ))}
                  </ul>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-faint">
                      Rubric v{grade.rubricVersion} · {grade.aiResult.model} · {grade.aiResult.prompt_version}
                    </p>
                    {!locked && (
                      <button
                        className="btn-ghost btn-sm"
                        disabled={regrade.isPending}
                        onClick={() => regrade.mutate()}
                        title="Ask the AI to mark this answer again from scratch. If the marks change a lot, you choose which result counts."
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Mark again
                      </button>
                    )}
                  </div>
                </>
              ) : answer.gradeStatus === "queued" && answer.gradeError ? (
                <p className="flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-sm text-[#6b4300]">
                  <Spinner className="mt-0.5 h-4 w-4 shrink-0" /> {answer.gradeError}
                </p>
              ) : answer.gradeStatus === "waiting_rubric" ? (
                <p className="rounded-lg bg-paper px-3 py-2 text-sm text-muted">Waiting for this question's rubric to be locked.</p>
              ) : answer.gradeStatus === "failed" ? (
                <div className="flex flex-wrap items-center gap-3 rounded-lg bg-mark-soft px-3 py-2 text-sm text-mark">
                  Marking failed: {answer.gradeError}
                  <button className="btn-quiet btn-sm" onClick={() => regrade.mutate()}>
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Try again
                  </button>
                </div>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted">
                  <Spinner /> Marking against the locked rubric (three passes)…
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ page

const DISMISSABLE = new Set(["READING_UNAVAILABLE", "ORPHAN_TEXT", "NO_COVER", "UNUSABLE_PAGE", "WRONG_EXAM"]);

export function ScriptReview() {
  const { examId, scriptId } = useParams() as { examId: string; scriptId: string };
  const client = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const detail = useQuery({
    queryKey: ["script", scriptId],
    queryFn: () => api.get<ScriptDetail>(`/scripts/${scriptId}`),
    refetchInterval: (q) => {
      const d = q.state.data;
      return d && d.questions.some((x) => x.answer && ["pending", "queued"].includes(x.answer.gradeStatus) && x.answer.transcriptStatus === "confirmed")
        ? 1500
        : false;
    },
  });
  const list = useQuery({ queryKey: ["scripts", examId], queryFn: () => api.get<{ scripts: ScriptSummary[] }>(`/exams/${examId}/scripts`) });
  const students = useQuery({ queryKey: ["students", examId], queryFn: () => api.get<{ students: Student[] }>(`/exams/${examId}/students`) });

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["script", scriptId] });
    void client.invalidateQueries({ queryKey: ["scripts", examId] });
    void client.invalidateQueries({ queryKey: ["exam", examId] });
  };
  const approve = useMutation({
    mutationFn: () => api.post<{ finalTotal: number }>(`/scripts/${scriptId}/approve`),
    onSuccess: (r) => {
      refresh();
      toast(`Approved: ${r.finalTotal} marks recorded`);
      if (next) navigate(`/exams/${examId}/scripts/${next.id}`);
    },
  });
  const reopen = useMutation({ mutationFn: () => api.post(`/scripts/${scriptId}/reopen`), onSuccess: refresh });
  const assign = useMutation({ mutationFn: (studentId: string) => api.patch(`/scripts/${scriptId}`, { studentId }), onSuccess: refresh });
  const dismiss = useMutation({ mutationFn: (code: string) => api.post(`/scripts/${scriptId}/dismiss-flag`, { code }), onSuccess: refresh });
  const remove = useMutation({
    mutationFn: () => api.delete(`/scripts/${scriptId}`),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["scripts", examId] });
      navigate(`/exams/${examId}/scripts`);
    },
  });

  if (detail.error) return <ErrorNote error={detail.error} />;
  if (!detail.data) return <Loading />;
  const { script, student, pages, questions } = detail.data;
  const locked = script.status === "approved";
  const all = list.data?.scripts ?? [];
  const index = all.findIndex((s) => s.id === scriptId);
  const prev = index > 0 ? all[index - 1] : undefined;
  const next = index >= 0 && index < all.length - 1 ? all[index + 1] : undefined;
  const pendingChecks = questions.filter((q) => q.answer?.transcriptStatus === "needs_check").length;
  const ungraded = questions.filter((q) => !q.grade || q.answer?.gradeStatus !== "graded").length;
  const blocker = script.status === "needs_identity"
    ? "Confirm who this paper belongs to first."
    : !student
    ? "Assign this script to a student first."
    : pendingChecks
      ? `Check ${pendingChecks} transcript${pendingChecks > 1 ? "s" : ""} first.`
      : ungraded
        ? "Wait for marking to finish."
        : null;
  const total = questions.reduce((s, q) => s + (q.effectiveMarks ? Object.values(q.effectiveMarks).reduce((a, b) => a + b, 0) : 0), 0);
  const status = SCRIPT_STATUS[script.status];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link to={`/exams/${examId}/review`} className="flex items-center gap-1.5 text-sm text-muted hover:text-text">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to review
        </Link>
        <div className="flex items-center gap-1">
          <button className="btn-ghost btn-sm" disabled={!prev} onClick={() => prev && navigate(`/exams/${examId}/scripts/${prev.id}`)}>
            <ChevronLeft className="h-4 w-4" aria-hidden /> Previous
          </button>
          <span className="px-2 text-xs text-faint">{index >= 0 ? `${index + 1} of ${all.length}` : ""}</span>
          <button className="btn-ghost btn-sm" disabled={!next} onClick={() => next && navigate(`/exams/${examId}/scripts/${next.id}`)}>
            Next <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>

      <header className="mb-6 flex flex-wrap items-center justify-between gap-5">
        <div className="min-w-0">
          {student ? (
            <h1 className="text-[28px] leading-tight font-bold text-ink">{student.name}</h1>
          ) : (
            <h1 className="text-[28px] leading-tight font-bold text-ink">Unidentified script</h1>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-sm text-muted">
            <Pill tone={status.tone}>{status.label}</Pill>
            {student && <span className="font-mono">{student.rollNo}</span>}
            {!student && script.detectedRollNo && <span>Roll number read: {script.detectedRollNo}</span>}
            <Confidence value={script.confidence} />
          </div>
        </div>
        <RedMark value={total} max={script.maxTotal} size="lg" />
      </header>

      {script.status === "needs_identity" && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm">
          <span className="text-[#6b4300]">
            <strong>Whose paper is this?</strong> It isn't read or marked until you confirm the student.
          </span>
          <Link to={`/exams/${examId}/identity`} className="btn-quiet btn-sm">
            Open "Who is this?"
          </Link>
        </div>
      )}
      {!student && script.status !== "needs_identity" && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3">
          <span className="text-sm font-semibold text-warn">Who wrote this script?</span>
          <select className="field w-auto min-w-64" defaultValue="" onChange={(e) => e.target.value && assign.mutate(e.target.value)} aria-label="Assign student">
            <option value="">Choose a student</option>
            {(students.data?.students ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.rollNo} · {s.name}
              </option>
            ))}
          </select>
          <ErrorNote error={assign.error} />
        </div>
      )}
      {script.flags.filter((f) => !["NO_STUDENT", "UNKNOWN_ROLL_NO", "NEEDS_IDENTITY"].includes(f.code)).length > 0 && (
        <ul className="mb-5 space-y-2">
          {script.flags
            .filter((f) => f.code !== "NO_STUDENT" && f.code !== "UNKNOWN_ROLL_NO" && f.code !== "NEEDS_IDENTITY")
            .map((f) => (
              <li key={f.code} className="flex items-start justify-between gap-3 rounded-xl bg-warn-soft px-4 py-2.5 text-sm text-warn">
                <span className="flex gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {f.message}
                </span>
                {DISMISSABLE.has(f.code) && !locked && (
                  <button className="shrink-0 text-xs font-semibold underline" onClick={() => dismiss.mutate(f.code)}>
                    Dismiss
                  </button>
                )}
              </li>
            ))}
        </ul>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="xl:sticky xl:top-6 xl:self-start">
          <PageViewer pages={pages} />
        </div>
        <div className="space-y-4">
          {questions.map((q) => (
            <QuestionCard key={q.id} q={q} locked={locked} onSaved={refresh} />
          ))}
        </div>
      </div>

      <div className="sticky bottom-0 z-10 mt-6 -mx-5 flex flex-wrap items-center gap-3 border-t border-line bg-paper/95 px-5 py-4 backdrop-blur sm:-mx-8 sm:px-8 lg:-mx-10 lg:px-10">
        {locked ? (
          <>
            <span className="flex items-center gap-2 text-sm font-semibold text-ok">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Approved: {script.finalTotal} of {script.maxTotal} marks recorded
            </span>
            <button className="btn-quiet btn-sm ml-auto" onClick={() => reopen.mutate()} disabled={reopen.isPending}>
              Reopen
            </button>
          </>
        ) : (
          <>
            <button className="btn-ghost btn-sm text-mark" onClick={() => setConfirmDelete(true)}>
              Delete script
            </button>
            <span className={`ml-auto text-sm text-muted ${blocker ? "order-last w-full sm:order-none sm:w-auto" : "hidden sm:inline"}`}>
              {blocker ?? "Check the marks, change any you disagree with, then approve."}
            </span>
            <button className="btn-mark ml-auto sm:ml-0" disabled={Boolean(blocker) || approve.isPending} onClick={() => approve.mutate()}>
              {approve.isPending && <Spinner />} Approve {total} / {script.maxTotal}
            </button>
          </>
        )}
        <ErrorNote error={approve.error ?? reopen.error} className="w-full" />
      </div>

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this script?">
        <p className="text-muted">Its answers and marks are removed. The scanned pages stay in the upload.</p>
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-quiet" onClick={() => setConfirmDelete(false)}>
            Cancel
          </button>
          <button className="btn-mark" onClick={() => remove.mutate()}>
            Delete script
          </button>
        </div>
      </Dialog>
    </>
  );
}
