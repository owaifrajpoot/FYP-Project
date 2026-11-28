import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileText, Keyboard, ScanLine, UploadCloud } from "lucide-react";
import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link } from "react-router";

import { Dialog } from "../../../components/Dialog";
import { useToast } from "../../../components/Toast";
import { Confidence, Empty, ErrorNote, Loading, Pill, RedMark, Spinner } from "../../../components/ui";
import { api } from "../../../lib/api";
import { bytes, SCRIPT_STATUS, when } from "../../../lib/format";
import type { Batch, ScriptSummary, Student } from "../../../lib/types";
import { useExam, useExamId } from "./useExam";

function BatchRow({ batch }: { batch: Batch }) {
  const busy = batch.status === "queued" || batch.status === "processing";
  const pct = batch.pageCount ? Math.round((batch.pagesDone / batch.pageCount) * 100) : 0;
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3.5">
      <FileText className="h-5 w-5 shrink-0 text-faint" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{batch.originalName}</p>
        <p className="text-xs text-faint">
          {bytes(batch.size)} · uploaded {when(batch.createdAt)} ·{" "}
          {batch.pagesPerScript ? `${batch.pagesPerScript} pages per student` : "split by cover sheet"}
        </p>
      </div>
      {busy ? (
        <div className="w-56">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="flex items-center gap-1.5">
              <Spinner className="h-3 w-3" /> {batch.status === "queued" ? "Waiting…" : `Cleaning page ${batch.pagesDone + 1}${batch.pageCount ? ` of ${batch.pageCount}` : ""}`}
            </span>
            <span>{pct}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(4, pct)}%` }} />
          </div>
        </div>
      ) : batch.status === "failed" ? (
        <span className="text-sm text-mark">Failed: {batch.error}</span>
      ) : (
        <span className="text-sm text-muted">
          {batch.pageCount} pages → <strong className="text-text">{batch.scriptCount} scripts</strong>
          {batch.unusablePages > 0 && <span className="text-mark"> · {batch.unusablePages} unreadable</span>}
        </span>
      )}
    </li>
  );
}

export function Scripts() {
  const examId = useExamId();
  const exam = useExam();
  const client = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [pagesPerScript, setPagesPerScript] = useState("0");
  const [typing, setTyping] = useState(false);
  const [filter, setFilter] = useState<"all" | "attention">("all");

  const batches = useQuery({
    queryKey: ["batches", examId],
    queryFn: () => api.get<{ batches: Batch[] }>(`/exams/${examId}/batches`),
    refetchInterval: (q) => (q.state.data?.batches.some((b) => b.status === "queued" || b.status === "processing") ? 1500 : false),
  });
  const scripts = useQuery({
    queryKey: ["scripts", examId],
    queryFn: () => api.get<{ scripts: ScriptSummary[] }>(`/exams/${examId}/scripts`),
    refetchInterval: (q) =>
      batches.data?.batches.some((b) => b.status !== "done" && b.status !== "failed") ||
      q.state.data?.scripts.some((s) => s.status === "processing" || s.status === "grading")
        ? 2000
        : false,
  });
  const students = useQuery({ queryKey: ["students", examId], queryFn: () => api.get<{ students: Student[] }>(`/exams/${examId}/students`) });

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("pagesPerScript", pagesPerScript);
      form.append("file", file);
      return api.upload(`/exams/${examId}/batches`, form);
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["batches", examId] });
      toast("Uploaded. Pages are being cleaned and split per student.");
    },
  });
  const typed = useMutation({
    mutationFn: (body: unknown) => api.post(`/exams/${examId}/scripts/typed`, body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["scripts", examId] });
      setTyping(false);
      toast("Answers added and sent for marking");
    },
  });

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) upload.mutate(file);
  };
  const onTyped = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    typed.mutate({
      studentId: form.get("studentId") || undefined,
      answers: (exam.data?.questions ?? []).map((q) => ({ questionId: q._id, text: String(form.get(`q-${q._id}`) ?? "") })),
    });
  };

  if (!exam.data) return <Loading />;
  const questions = exam.data.questions;
  const unlocked = questions.filter((q) => !q.rubric?.locked).length;
  const all = scripts.data?.scripts ?? [];
  const attention = all.filter((s) => s.status !== "approved" && (s.status === "needs_check" || s.flags.length > 0 || s.needsReview));
  const shown = filter === "attention" ? attention : all;

  return (
    <div className="space-y-8">
      {questions.length === 0 ? (
        <Empty icon={<ScanLine className="h-8 w-8" />} title="Add the questions first" action={<Link to="../questions" className="btn-primary">Go to questions</Link>}>
          Scripts are read and split by question, so the exam needs its questions before uploading.
        </Empty>
      ) : (
        <section className="grid gap-4 lg:grid-cols-[1fr_300px]">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`relative flex flex-col items-center justify-center rounded-[18px] border-2 border-dashed px-6 py-10 text-center transition-colors ${
              dragging ? "border-primary bg-primary-soft" : "border-line-strong bg-surface"
            }`}
          >
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary-soft text-primary">
              {upload.isPending ? <Spinner className="h-6 w-6" /> : <UploadCloud className="h-7 w-7" aria-hidden />}
            </span>
            <p className="mt-4 font-display text-xl font-bold text-ink">Drop the scanned scripts here</p>
            <p className="mt-1 max-w-md text-sm text-muted">One PDF of the whole stack, from a scanner or a phone scanning app. Single JPG or PNG photos work too.</p>
            <button className="btn-primary mt-5" onClick={() => input.current?.click()} disabled={upload.isPending}>
              Choose file
            </button>
            <input
              ref={input}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload.mutate(file);
                e.target.value = "";
              }}
            />
            <ErrorNote error={upload.error} className="mt-4" />
          </div>
          <div className="panel space-y-4 p-5">
            <div>
              <label className="label" htmlFor="pps">
                How should pages be split per student?
              </label>
              <select id="pps" className="field" value={pagesPerScript} onChange={(e) => setPagesPerScript(e.target.value)}>
                <option value="0">By the QR code on each cover sheet</option>
                {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={n}>
                    Every {n} page{n > 1 ? "s" : ""} is one student
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-faint">Cover sheets come from “Answer sheets”. Without them, scripts must have the same number of pages.</p>
            </div>
            {unlocked > 0 && (
              <p className="flex gap-2 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                {unlocked} rubric{unlocked > 1 ? "s are" : " is"} not locked. Scripts will be read now and marked once you lock them.
              </p>
            )}
            <button className="btn-quiet w-full" onClick={() => setTyping(true)}>
              <Keyboard className="h-4 w-4" aria-hidden /> Type answers instead
            </button>
          </div>
        </section>
      )}

      {(batches.data?.batches.length ?? 0) > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-bold text-ink">Uploads</h2>
          <ul className="panel divide-y divide-line">{batches.data!.batches.map((b) => <BatchRow key={b._id} batch={b} />)}</ul>
        </section>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-ink">Scripts</h2>
          {all.length > 0 && (
            <div className="flex rounded-lg border border-line bg-surface p-0.5 text-sm" role="tablist">
              {(["all", "attention"] as const).map((f) => (
                <button
                  key={f}
                  role="tab"
                  aria-selected={filter === f}
                  className={`rounded-md px-3 py-1 font-medium ${filter === f ? "bg-ink text-white" : "text-muted hover:text-text"}`}
                  onClick={() => setFilter(f)}
                >
                  {f === "all" ? `All ${all.length}` : `Needs you ${attention.length}`}
                </button>
              ))}
            </div>
          )}
        </div>
        <ErrorNote error={scripts.error} />
        {scripts.isSuccess && all.length === 0 && <p className="text-sm text-muted">No scripts yet. Upload a PDF above.</p>}
        {shown.length > 0 && (
          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-line bg-paper/60 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Student</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Needs attention</th>
                  <th className="px-3 py-2.5 font-medium">AI confidence</th>
                  <th className="px-5 py-2.5 text-right font-medium">Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((s) => {
                  const status = SCRIPT_STATUS[s.status];
                  const issues = [
                    ...(s.answers.needsCheck ? [`${s.answers.needsCheck} transcript${s.answers.needsCheck > 1 ? "s" : ""} to check`] : []),
                    ...s.flags.map((f) => f.message),
                  ];
                  if (!issues.length && s.needsReview && s.status === "graded") issues.push("Some marks need your judgement");
                  return (
                    <tr key={s.id} className="group hover:bg-paper/50">
                      <td className="px-5 py-3">
                        <Link to={`/exams/${examId}/scripts/${s.id}`} className="font-semibold text-ink group-hover:text-primary">
                          {s.student ? s.student.name : s.detectedRollNo ? `Roll ${s.detectedRollNo}` : "Unidentified script"}
                        </Link>
                        <p className="text-xs text-faint">
                          {s.student?.rollNo ?? "no student"} · {s.source === "typed" ? "typed" : `${s.pageCount} page${s.pageCount === 1 ? "" : "s"}`}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <Pill tone={status.tone}>{status.label}</Pill>
                      </td>
                      <td className="max-w-[280px] px-3 py-3 text-xs text-warn">
                        {issues.length ? <span className="line-clamp-2">{issues.join(" · ")}</span> : <span className="text-faint">—</span>}
                      </td>
                      <td className="px-3 py-3">
                        <Confidence value={s.confidence} />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <RedMark value={s.finalTotal ?? s.aiTotal} max={s.maxTotal} size="sm" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog open={typing} onClose={() => setTyping(false)} title="Type a student's answers" wide>
        <form onSubmit={onTyped} className="space-y-4">
          <div>
            <label className="label" htmlFor="studentId">
              Student
            </label>
            <select id="studentId" name="studentId" className="field" required>
              <option value="">Choose a student</option>
              {(students.data?.students ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.rollNo} · {s.name}
                </option>
              ))}
            </select>
            {!students.data?.students.length && <p className="mt-1 text-xs text-warn">Add students on the Students tab first.</p>}
          </div>
          {questions.map((q) => (
            <div key={q._id}>
              <label className="label" htmlFor={`q-${q._id}`}>
                Q{q.number}. {q.text}
              </label>
              <textarea id={`q-${q._id}`} name={`q-${q._id}`} rows={4} className="field font-reading" />
            </div>
          ))}
          <ErrorNote error={typed.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-quiet" onClick={() => setTyping(false)}>
              Cancel
            </button>
            <button className="btn-primary" disabled={typed.isPending}>
              Add and mark
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
