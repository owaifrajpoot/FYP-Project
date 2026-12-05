import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FileText, Keyboard, ScanLine, UploadCloud } from "lucide-react";
import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";

import { Dialog } from "../../../components/Dialog";
import { useToast } from "../../../components/Toast";
import { Confidence, Empty, ErrorNote, Loading, Pill, RedMark, Spinner } from "../../../components/ui";
import { api, ApiError } from "../../../lib/api";
import { bytes, SCRIPT_STATUS, when } from "../../../lib/format";
import type { AiStatus, Batch, ScriptSummary, SplitMode, Student } from "../../../lib/types";
import { useExam, useExamId } from "./useExam";

const BUSY: Batch["status"][] = ["queued", "processing", "reading", "splitting"];

function splitLabel(batch: Batch) {
  const mode = batch.splitMode ?? (batch.pagesPerScript ? "pages" : "qr");
  if (mode === "cover") return "split by reading the cover pages";
  if (mode === "pages") return `${batch.pagesPerScript} pages per student`;
  return "split by QR cover sheets";
}

function busyText(batch: Batch) {
  const of = batch.pageCount ? ` of ${batch.pageCount}` : "";
  if (batch.status === "queued") return "Waiting to start…";
  if (batch.status === "processing") return `Cleaning page ${Math.min(batch.pagesDone + 1, batch.pageCount || Infinity)}${of}`;
  if (batch.status === "reading") return `Reading page ${Math.min(batch.pagesDone + 1, batch.pageCount || Infinity)}${of}`;
  return "Matching papers to students…";
}

function BatchRow({ batch }: { batch: Batch }) {
  const busy = BUSY.includes(batch.status);
  const pct = batch.pageCount ? Math.round((batch.pagesDone / batch.pageCount) * 100) : 0;
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3.5">
      <FileText className="h-5 w-5 shrink-0 text-faint" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{batch.originalName}</p>
        <p className="text-xs text-faint">
          {bytes(batch.size)} · uploaded {when(batch.createdAt)} ·{" "}
          {splitLabel(batch)}
        </p>
      </div>
      {busy ? (
        <div className="w-56">
          <div className="flex items-center justify-between text-xs text-muted">
            <span className="flex items-center gap-1.5">
              <Spinner className="h-3 w-3" /> {busyText(batch)}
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
          {batch.pageCount} pages → <strong className="text-text">{batch.scriptCount} papers</strong>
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
  const [chosenSplit, setSplitMode] = useState<SplitMode | null>(null);
  const [pagesPerScript, setPagesPerScript] = useState("4");
  const [typing, setTyping] = useState(false);
  const [params] = useSearchParams();
  const [filter, setFilter] = useState<"all" | "attention">(params.get("filter") === "attention" ? "attention" : "all");
  const [duplicate, setDuplicate] = useState<{ file: File; message: string } | null>(null);

  const batches = useQuery({
    queryKey: ["batches", examId],
    queryFn: () => api.get<{ batches: Batch[] }>(`/exams/${examId}/batches`),
    refetchInterval: (q) => (q.state.data?.batches.some((b) => BUSY.includes(b.status)) ? 1500 : false),
  });
  const scripts = useQuery({
    queryKey: ["scripts", examId],
    queryFn: () => api.get<{ scripts: ScriptSummary[] }>(`/exams/${examId}/scripts`),
    refetchInterval: (q) =>
      batches.data?.batches.some((b) => b.status !== "done" && b.status !== "failed") ||
      q.state.data?.scripts.some((s) => s.status === "processing" || s.status === "grading" || (s.status === "needs_check" && s.answers.total === 0))
        ? 2000
        : false,
  });
  const students = useQuery({ queryKey: ["students", examId], queryFn: () => api.get<{ students: Student[] }>(`/exams/${examId}/students`) });
  const aiStatus = useQuery({ queryKey: ["ai-status"], queryFn: () => api.get<AiStatus>("/ai-status"), refetchInterval: 30_000 });
  // Reading covers needs a real model; the offline stand-in can't read names.
  const offlineAi = aiStatus.data?.provider === "fake";
  const preferred = aiStatus.data?.defaultSplitMode ?? "cover";
  const splitMode: SplitMode = chosenSplit ?? (offlineAi && preferred === "cover" ? "qr" : preferred);

  const upload = useMutation({
    mutationFn: ({ file, force = false }: { file: File; force?: boolean }) => {
      const form = new FormData();
      form.append("splitMode", splitMode);
      if (splitMode === "pages") form.append("pagesPerScript", pagesPerScript);
      if (force) form.append("force", "true");
      form.append("file", file);
      return api.upload(`/exams/${examId}/batches`, form);
    },
    onSuccess: () => {
      setDuplicate(null);
      void client.invalidateQueries({ queryKey: ["batches", examId] });
      void client.invalidateQueries({ queryKey: ["exam", examId] });
      toast("Uploaded. Pages are being cleaned, read and split per student. You can leave this page.");
    },
    onError: (error, { file }) => {
      const details = error instanceof ApiError ? (error.details as { code?: string } | undefined) : undefined;
      if (details?.code === "DUPLICATE_UPLOAD") setDuplicate({ file, message: error.message });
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
    if (file) upload.mutate({ file });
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
                if (file) upload.mutate({ file });
                e.target.value = "";
              }}
            />
            {!duplicate && <ErrorNote error={upload.error} className="mt-4" />}
          </div>
          <div className="panel space-y-4 p-5">
            <fieldset>
              <legend className="label">How should the file be split by student?</legend>
              <div className="space-y-2">
                {(
                  [
                    ["cover", "Read the cover pages", "Names and roll numbers are read from each paper and matched to the class list. Works with any answer book."],
                    ["qr", "QR cover sheets", "Only if you printed Fairmark's QR answer sheets."],
                    ["pages", "Every N pages", "Only if every paper has exactly the same number of pages."],
                  ] as [SplitMode, string, string][]
                ).map(([value, label, hint]) => (
                  <label
                    key={value}
                    className={`flex gap-3 rounded-lg border px-3 py-2.5 ${
                      value === "cover" && offlineAi ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                    } ${splitMode === value ? "border-primary bg-primary-soft/50" : "border-line"}`}
                  >
                    <input
                      type="radio"
                      name="splitMode"
                      value={value}
                      checked={splitMode === value}
                      disabled={value === "cover" && offlineAi}
                      onChange={() => setSplitMode(value)}
                      className="mt-1 accent-primary"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-text">
                        {label}
                        {value === "cover" && <span className="ml-1.5 text-xs font-medium text-primary">recommended</span>}
                      </span>
                      <span className="block text-xs text-muted">
                        {value === "cover" && offlineAi ? (
                          <>
                            Needs a real AI model to read names.{" "}
                            <Link to="/help#ai-setup" className="font-semibold underline">
                              Set one up
                            </Link>
                          </>
                        ) : (
                          hint
                        )}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {splitMode === "pages" && (
                <div className="mt-2 flex items-center gap-2 text-sm">
                  <label htmlFor="pps">Pages per student</label>
                  <input
                    id="pps"
                    type="number"
                    min={1}
                    max={50}
                    className="field w-20 py-1"
                    value={pagesPerScript}
                    onChange={(e) => setPagesPerScript(e.target.value)}
                  />
                </div>
              )}
              {splitMode === "cover" && !students.data?.students.length && (
                <p className="mt-2 flex gap-2 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                  <span>
                    Add the class list first.{" "}
                    <Link to="../students" className="font-semibold underline">
                      Students tab
                    </Link>
                  </span>
                </p>
              )}
            </fieldset>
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
                        <Link
                          to={s.status === "needs_identity" ? `/exams/${examId}/identity` : `/exams/${examId}/scripts/${s.id}`}
                          className="font-semibold text-ink group-hover:text-primary"
                        >
                          {s.student
                            ? s.student.name
                            : s.identity?.readName
                              ? `${s.identity.readName}?`
                              : s.detectedRollNo
                                ? `Roll ${s.detectedRollNo}?`
                                : "Unidentified paper"}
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

      <Dialog open={Boolean(duplicate)} onClose={() => setDuplicate(null)} title="Already uploaded">
        <p className="text-muted">{duplicate?.message}</p>
        <p className="mt-3 text-muted">
          Uploading it again reads and marks the same papers a second time, which uses AI requests and can give different marks. Usually you
          don't need to.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn-quiet" onClick={() => setDuplicate(null)}>
            Keep the existing papers
          </button>
          <button className="btn-ghost" disabled={upload.isPending} onClick={() => duplicate && upload.mutate({ file: duplicate.file, force: true })}>
            Upload again anyway
          </button>
        </div>
      </Dialog>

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
